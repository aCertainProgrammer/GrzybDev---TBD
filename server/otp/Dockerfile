FROM eclipse-temurin:21-jre
# A pinned upstream Maven artifact avoids depending on a moving OTP image tag.
ADD https://repo.maven.apache.org/maven2/org/opentripplanner/otp-shaded/2.8.1/otp-shaded-2.8.1.jar /opt/otp/otp.jar
WORKDIR /var/opentripplanner
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/opt/otp/otp.jar"]
CMD ["--load", "--serve", "/var/opentripplanner"]
