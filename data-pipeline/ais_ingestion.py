from pyspark.sql import SparkSession
from pyspark.sql import functions as F
from pyspark.sql.window import Window
from pyspark.sql.types import DoubleType

# Initialize Production SparkSession with Hive support and optimized configurations
spark = SparkSession.builder \
    .appName("TensorPort_AIS_Ingestion_Pipeline") \
    .enableHiveSupport() \
    .config("spark.sql.shuffle.partitions", "800") \
    .config("spark.sql.adaptive.enabled", "true") \
    .config("spark.sql.adaptive.coalescePartitions.enabled", "true") \
    .config("spark.sql.windowExec.buffer.in.memory.threshold", "100000") \
    .getOrCreate()

# ==========================================
# 1. CONSTANTS & UDFs
# ==========================================
HDFS_RAW_AIS_PATH = "hdfs:///data/maritime/raw/ais/*/*.parquet"
EARTH_RADIUS_NM = 3440.065  # Nautical miles
MAX_VESSEL_SPEED_KNOTS = 50.0

# Haversine distance expression for Spark SQL (returns distance in Nautical Miles)
def haversine(lat1, lon1, lat2, lon2):
    return F.expr(f"""
        {EARTH_RADIUS_NM} * 2 * ASIN(SQRT(
            POWER(SIN(RADIANS({lat2} - {lat1}) / 2), 2) +
            COS(RADIANS({lat1})) * COS(RADIANS({lat2})) *
            POWER(SIN(RADIANS({lon2} - {lon1}) / 2), 2)
        ))
    """)

# Define Choke Point Bounding Boxes (min_lon, max_lon, min_lat, max_lat)
CHOKE_POINTS = {
    'Suez': (32.2, 32.6, 29.8, 31.4),
    'Panama': (-80.0, -79.5, 8.8, 9.4),
    'Malacca': (95.0, 103.5, 1.2, 5.5),
    'Hormuz': (54.0, 56.5, 25.5, 27.0)
}

# ==========================================
# 2. INGESTION & DATA QUALITY FILTERING
# ==========================================
raw_ais_df = spark.read.parquet(HDFS_RAW_AIS_PATH)

# Filter 1: Geographic boundaries & nulls
cleaned_geo_df = raw_ais_df.filter(
    F.col("lat").isNotNull() & F.col("lon").isNotNull() &
    F.col("timestamp").isNotNull() & F.col("mmsi").isNotNull() &
    F.col("lat").between(-90.0, 90.0) & F.col("lon").between(-180.0, 180.0)
)

# Window partitioned by vessel (MMSI) ordered by time
vessel_window = Window.partitionBy("mmsi").orderBy("timestamp")

# Filter 2: Anti-spoofing / Impossible jumps (Kinematic validation)
with_prev_df = cleaned_geo_df \
    .withColumn("prev_lat", F.lag("lat").over(vessel_window)) \
    .withColumn("prev_lon", F.lag("lon").over(vessel_window)) \
    .withColumn("prev_time", F.lag("timestamp").over(vessel_window))

kinematic_valid_df = with_prev_df \
    .withColumn("time_delta_hours", (F.unix_timestamp("timestamp") - F.unix_timestamp("prev_time")) / 3600.0) \
    .withColumn("distance_nm", haversine("prev_lat", "prev_lon", "lat", "lon")) \
    .withColumn("calculated_speed_knots", F.when(F.col("time_delta_hours") > 0, F.col("distance_nm") / F.col("time_delta_hours")).otherwise(0.0)) \
    .filter((F.col("prev_lat").isNull()) | (F.col("calculated_speed_knots") <= MAX_VESSEL_SPEED_KNOTS))

# ==========================================
# 3. INTERPOLATION (Missing Radar Pings)
# ==========================================
# Forward fill coordinates if the gap is strictly less than 2 hours but greater than 10 mins
vessel_window_ffill = vessel_window.rowsBetween(Window.unboundedPreceding, Window.currentRow)

interpolated_df = kinematic_valid_df \
    .withColumn("interpolated_lat", 
                F.when((F.col("time_delta_hours") <= 2.0) & (F.col("time_delta_hours") > 0.16),
                       F.last("lat", ignorenulls=True).over(vessel_window_ffill)).otherwise(F.col("lat"))) \
    .withColumn("interpolated_lon", 
                F.when((F.col("time_delta_hours") <= 2.0) & (F.col("time_delta_hours") > 0.16),
                       F.last("lon", ignorenulls=True).over(vessel_window_ffill)).otherwise(F.col("lon")))

# ==========================================
# 4. CHOKE POINT TAGGING & AGGREGATION
# ==========================================
# UDF / Expression to tag choke points based on bounding boxes
choke_point_cond = F.lit("Open_Sea")
for cp_name, (min_lon, max_lon, min_lat, max_lat) in CHOKE_POINTS.items():
    choke_point_cond = F.when(
        F.col("interpolated_lon").between(min_lon, max_lon) & 
        F.col("interpolated_lat").between(min_lat, max_lat), 
        cp_name
    ).otherwise(choke_point_cond)

tagged_df = interpolated_df.withColumn("choke_point", choke_point_cond)

# 4A. Congestion Coefficient (Hourly density per choke point)
tagged_df = tagged_df.withColumn("hour_bucket", F.date_trunc("hour", "timestamp"))

congestion_df = tagged_df.filter(F.col("choke_point") != "Open_Sea") \
    .groupBy("choke_point", "hour_bucket") \
    .agg(
        F.countDistinct("mmsi").alias("unique_vessels"),
        F.avg("calculated_speed_knots").alias("avg_speed_knots")
    ) \
    .withColumn("congestion_coefficient", 
                F.col("unique_vessels") / (F.col("avg_speed_knots") + 0.1)) # Prevent div by zero

# 4B. Transit Delays (Time taken to cross a choke point)
# Group consecutive pings within the same choke point for a specific vessel into "transit events"
state_change_window = Window.partitionBy("mmsi").orderBy("timestamp")
choke_transit_df = tagged_df.filter(F.col("choke_point") != "Open_Sea") \
    .withColumn("prev_cp", F.lag("choke_point").over(state_change_window)) \
    .withColumn("is_new_transit", F.when(F.col("choke_point") != F.col("prev_cp"), 1).otherwise(0)) \
    .withColumn("transit_id", F.sum("is_new_transit").over(state_change_window))

transit_delay_df = choke_transit_df \
    .groupBy("mmsi", "choke_point", "transit_id", F.to_date("timestamp").alias("transit_date")) \
    .agg(
        F.min("timestamp").alias("entry_time"),
        F.max("timestamp").alias("exit_time")
    ) \
    .withColumn("transit_duration_hours", 
                (F.unix_timestamp("exit_time") - F.unix_timestamp("entry_time")) / 3600.0) \
    .filter(F.col("transit_duration_hours") > 0.5) # Filter out edge touches

daily_transit_aggregates_df = transit_delay_df \
    .groupBy("choke_point", "transit_date") \
    .agg(
        F.avg("transit_duration_hours").alias("avg_transit_delay_hours"),
        F.percentile_approx("transit_duration_hours", 0.95).alias("p95_transit_delay_hours")
    )

# ==========================================
# 5. WRITE TO HIVE (Production expose)
# ==========================================
congestion_df.write \
    .mode("overwrite") \
    .partitionBy("hour_bucket") \
    .format("parquet") \
    .saveAsTable("tensorport_db.choke_point_congestion")

daily_transit_aggregates_df.write \
    .mode("overwrite") \
    .partitionBy("transit_date") \
    .format("parquet") \
    .saveAsTable("tensorport_db.choke_point_transit_delays")