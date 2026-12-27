FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /app
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN sh ./mvnw -q dependency:go-offline
COPY src src
RUN sh ./mvnw -q package -DskipTests

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app && mkdir live-cache && chown app:app live-cache
USER app
COPY --from=build /app/target/tensorport-*.jar app.jar
# 700 MB is enough for a 90-day closure; hosts set PORT
ENV PORT=8082 TENSORPORT_THREADS=2
EXPOSE 8082
HEALTHCHECK --interval=30s --start-period=60s CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" | grep -q '"ready":true'
ENTRYPOINT ["java", "-Xmx700m", "-jar", "app.jar"]
