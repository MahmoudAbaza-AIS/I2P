using Platform.I2P.Contracts.Dtos;

namespace Platform.I2P.Application.Connectors;

/// <summary>
/// Connector types shown in the Connector Catalog, matching the platform control-plane catalog.
/// Only REST API and SOAP API can be configured from the UI for now.
/// I2P is supervisory: catalog entries do not advertise control-layer writes.
/// </summary>
public static class ConnectorCatalog
{
    public static readonly IReadOnlyList<ConnectorTypeDto> Types =
    [
        T("opcua", "OPC UA", "Industrial Protocol", true),
        T("opcda", "OPC DA", "Industrial Protocol", false),
        T("modbus-tcp", "Modbus TCP", "Industrial Protocol", false),
        T("modbus-rtu", "Modbus RTU", "Industrial Protocol", false),
        T("iec101", "IEC 60870-5-101", "Industrial Protocol", false),
        T("iec104", "IEC 60870-5-104", "Industrial Protocol", false),
        T("iec61850", "IEC 61850", "Industrial Protocol", false),
        T("dnp3", "DNP3", "Industrial Protocol", false),
        T("bacnet", "BACnet", "Industrial Protocol", false),
        T("profinet", "PROFINET", "Industrial Protocol", false),
        T("ethernetip", "EtherNet/IP", "Industrial Protocol", false),
        T("canopen", "CANopen", "Industrial Protocol", false),
        T("mqtt", "MQTT", "Messaging", false),
        T("amqp", "AMQP", "Messaging", false),
        T("kafka", "Kafka", "Messaging", false),
        T("websocket", "WebSocket", "Messaging", false),
        T("sql", "Microsoft SQL Server", "Database", true),
        T("oracle", "Oracle Database", "Database", true),
        T("mysql", "MySQL", "Database", false),
        T("postgresql", "PostgreSQL", "Database", false),
        T("odbc", "ODBC Generic", "Database", false),
        T("jdbc", "JDBC Generic", "Database", false),
        T("rest", "REST API", "API / Web Service", true, configurable: true),
        T("soap", "SOAP API", "API / Web Service", false, configurable: true),
        T("grpc", "gRPC", "API / Web Service", false),
        T("xml-webservice", "XML Web Service", "API / Web Service", false),
        T("file", "CSV / File", "API / File", false),
        T("third-party", "ERP / MES / LIMS", "Enterprise Integration", false)
    ];

    public static ConnectorTypeDto? Find(string? type) =>
        Types.FirstOrDefault(x => string.Equals(x.Type, type?.Trim(), StringComparison.OrdinalIgnoreCase));

    public static string DriverLabel(ConnectorTypeDto type) =>
        type.ProductionDriver ? "Production" : "Framework/Demo";

    private static ConnectorTypeDto T(
        string type,
        string name,
        string category,
        bool production,
        bool configurable = false) =>
        new(type, name, category, production, ReadSupported: true, WriteSupported: false, configurable);
}
