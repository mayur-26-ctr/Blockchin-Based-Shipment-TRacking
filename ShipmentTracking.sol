// SPDX-License-Identifier: MIT
pragma solidity ^0.8.18;

/**
 * @title Blockchain Shipment Tracking System
 * @dev Simulates and stores product logistics custody handovers and status updates on-chain.
 */
contract ShipmentTracking {
    
    enum Status { CREATED, IN_TRANSIT, CUSTOMS, OUT_FOR_DELIVERY, DELIVERED, RETURNED }

    struct SensorData {
        int256 temperature; // in Celsius
        uint256 humidity;    // in RH %
    }

    struct TrackingUpdate {
        Status status;
        string location;
        uint256 timestamp;
        address carrier;
        SensorData sensor;
    }

    struct Shipment {
        string trackingId;
        string sender;
        string receiver;
        string origin;
        string destination;
        uint256 createdAt;
        Status currentStatus;
        TrackingUpdate[] history;
        bool exists;
    }

    address public owner;
    
    // Maps a unique Tracking ID string to a Shipment record
    mapping(string => Shipment) private shipments;
    
    // Array of all tracked IDs to fetch index sizes
    string[] private allTrackingIds;

    // Events to allow frontend indexing and transaction logs
    event ShipmentCreated(
        string indexed trackingId,
        string sender,
        string receiver,
        string origin,
        string destination,
        uint256 timestamp
    );

    event ShipmentStatusUpdated(
        string indexed trackingId,
        Status status,
        string location,
        address indexed carrier,
        int256 temperature,
        uint256 humidity,
        uint256 timestamp
    );

    modifier onlyOwner() {
        require(msg.sender == owner, "Only the contract owner can execute this");
        _;
    }

    modifier shipmentExists(string memory _trackingId) {
        require(shipments[_trackingId].exists, "Shipment ID does not exist in ledger");
        _;
    }

    constructor() {
        owner = msg.sender;
    }

    /**
     * @notice Registers a new shipment tracking record on the blockchain
     */
    function createShipment(
        string memory _trackingId,
        string memory _sender,
        string memory _receiver,
        string memory _origin,
        string memory _destination
    ) public {
        require(!shipments[_trackingId].exists, "Shipment tracking ID already registered!");
        
        Shipment storage newShipment = shipments[_trackingId];
        newShipment.trackingId = _trackingId;
        newShipment.sender = _sender;
        newShipment.receiver = _receiver;
        newShipment.origin = _origin;
        newShipment.destination = _destination;
        newShipment.createdAt = block.timestamp;
        newShipment.currentStatus = Status.CREATED;
        newShipment.exists = true;

        allTrackingIds.push(_trackingId);

        // Mine default creation update as block index 0 history
        newShipment.history.push(TrackingUpdate({
            status: Status.CREATED,
            location: _origin,
            timestamp: block.timestamp,
            carrier: msg.sender,
            sensor: SensorData(20, 50) // Default ambient readings
        }));

        emit ShipmentCreated(_trackingId, _sender, _receiver, _origin, _destination, block.timestamp);
    }

    /**
     * @notice Updates shipment location, custody status, and IoT sensor values
     */
    function updateStatus(
        string memory _trackingId,
        Status _status,
        string memory _location,
        int256 _temp,
        uint256 _humidity
    ) public shipmentExists(_trackingId) {
        Shipment storage shipment = shipments[_trackingId];
        
        // Ensure shipment isn't already completed
        require(shipment.currentStatus != Status.DELIVERED, "Shipment already marked as Delivered.");

        shipment.currentStatus = _status;
        
        TrackingUpdate memory update = TrackingUpdate({
            status: _status,
            location: _location,
            timestamp: block.timestamp,
            carrier: msg.sender,
            sensor: SensorData(_temp, _humidity)
        });

        shipment.history.push(update);

        emit ShipmentStatusUpdated(_trackingId, _status, _location, msg.sender, _temp, _humidity, block.timestamp);
    }

    /**
     * @notice Returns base shipment metadata
     */
    function getShipment(string memory _trackingId) 
        public 
        view 
        shipmentExists(_trackingId) 
        returns (
            string memory sender,
            string memory receiver,
            string memory origin,
            string memory destination,
            uint256 createdAt,
            Status currentStatus
        ) 
    {
        Shipment storage shipment = shipments[_trackingId];
        return (
            shipment.sender,
            shipment.receiver,
            shipment.origin,
            shipment.destination,
            shipment.createdAt,
            shipment.currentStatus
        );
    }

    /**
     * @notice Returns the full chronological custody timeline of updates for a shipment
     */
    function getShipmentHistory(string memory _trackingId) 
        public 
        view 
        shipmentExists(_trackingId) 
        returns (TrackingUpdate[] memory) 
    {
        return shipments[_trackingId].history;
    }

    /**
     * @notice Returns total number of registered shipments
     */
    function getTotalShipmentsCount() public view returns (uint256) {
        return allTrackingIds.length;
    }
}
