# Runtime image — expects a local publish into .publish/ (see docker-compose.yml build notes).
# Avoids pulling the large SDK image when the host can `dotnet publish`.
FROM mcr.microsoft.com/dotnet/aspnet:latest AS final
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8080
ENV ASPNETCORE_ENVIRONMENT=Production
EXPOSE 8080
COPY .publish/ .
# Orchestrator/reverse-proxy must probe /health/live and /health/ready before cutover (PR §9).
ENTRYPOINT ["dotnet", "Platform.I2P.Api.dll"]
