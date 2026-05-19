# Stage 1: Build the application
FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /app

# Copy wrapper and pom first to leverage Docker cache
# Fallback to copy everything if wrapper scripts aren't present yet
COPY . .

# Run Maven build (using the wrapper if it exists, else expecting a compiled jar)
# We use chmod just in case the wrapper isn't executable
RUN if [ -f "mvnw" ]; then chmod +x ./mvnw && ./mvnw clean package -DskipTests; \
    elif [ -f "pom.xml" ]; then apk add --no-cache maven && mvn clean package -DskipTests; \
    else echo "No pom.xml or mvnw found. Assuming pre-compiled jar is provided."; \
    fi

# Stage 2: Run the application
FROM eclipse-temurin:21-jre-alpine
WORKDIR /app

# Create a non-root user to run the app
RUN addgroup -S spring && adduser -S spring -G spring
USER spring:spring

# Copy the generated JAR file from the build stage
# Spring Boot typically builds to the /target directory
COPY --from=build /app/target/*.jar app.jar

EXPOSE 8080

ENTRYPOINT ["java", "-jar", "app.jar"]