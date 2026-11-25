// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface ISpaceRegistry {
    struct SpaceRecord {
        address owner;
        bytes32 dotNode;
        string dotName;
        string manifestUri;
        bytes32 interestsBloom;
        bool popVerified;
        uint64 updatedAt;
    }

    struct CircleRecord {
        bytes32 circleId;
        address creator;
        string name;
        string topicTag;
        bool requirePoP;
        uint32 maxMembers;
        uint32 memberCount;
        uint64 createdAt;
    }

    event SubnameRegistered(
        bytes32 indexed parentNode,
        bytes32 indexed subNode,
        string label,
        address indexed owner
    );
    event SpacePointerUpdated(
        bytes32 indexed dotNode,
        string manifestUri,
        bytes32 interestsBloom,
        uint64 updatedAt
    );
    event CircleCreated(
        bytes32 indexed circleId,
        address indexed creator,
        string name,
        bool requirePoP
    );
    event CircleJoined(bytes32 indexed circleId, address indexed member);
    event ContentBlobStored(bytes32 indexed uriHash, address indexed uploader);

    function registerSubname(
        bytes32 parentNode,
        string calldata label,
        address owner,
        string calldata initialManifestUri,
        bytes32 interestsBloom
    ) external returns (bytes32 subNode);

    function updateSpacePointer(
        bytes32 dotNode,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) external;

    function updateSpaceWithName(
        bytes32 dotNode,
        string calldata dotName,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) external;

    function getSpaceRecord(
        bytes32 dotNode
    ) external view returns (SpaceRecord memory);

    function listSpaces(
        uint256 offset,
        uint256 limit
    ) external view returns (SpaceRecord[] memory);

    function createCircle(
        string calldata name,
        string calldata topicTag,
        bool requirePoP,
        uint32 maxMembers
    ) external returns (bytes32 circleId);

    function joinCircle(bytes32 circleId) external;

    function listCircles(
        uint256 offset,
        uint256 limit
    ) external view returns (CircleRecord[] memory);

    function putContentBlob(
        bytes32 uriHash,
        string calldata jsonPayload
    ) external;

    function getContentBlob(
        bytes32 uriHash
    ) external view returns (string memory);
}
