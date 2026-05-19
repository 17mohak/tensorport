CREATE DATABASE IF NOT EXISTS tensorport_db;

-- Table for tracking historical route congestion coefficients
CREATE EXTERNAL TABLE IF NOT EXISTS tensorport_db.choke_point_congestion (
    choke_point STRING COMMENT 'Name of the maritime choke point (e.g., Suez, Panama)',
    unique_vessels BIGINT COMMENT 'Count of distinct MMSIs present in the bounding box',
    avg_speed_knots DOUBLE COMMENT 'Average velocity of all vessels in the zone',
    congestion_coefficient DOUBLE COMMENT 'Derived metric: unique_vessels / (avg_speed_knots + 0.1)'
)
PARTITIONED BY (
    hour_bucket TIMESTAMP COMMENT 'Truncated to the hour for time-series aggregation'
)
STORED AS PARQUET
TBLPROPERTIES ("parquet.compression"="SNAPPY");

-- Table for exposing baseline transit delays & latency via the Spring Boot backend
CREATE EXTERNAL TABLE IF NOT EXISTS tensorport_db.choke_point_transit_delays (
    choke_point STRING COMMENT 'Name of the maritime choke point',
    avg_transit_delay_hours DOUBLE COMMENT 'Average time required to pass through the choke point',
    p95_transit_delay_hours DOUBLE COMMENT '95th percentile transit duration (captures extreme delays/blockages)'
)
PARTITIONED BY (
    transit_date DATE COMMENT 'Partitioned by day for rapid historical scanning'
)
STORED AS PARQUET
TBLPROPERTIES ("parquet.compression"="SNAPPY");