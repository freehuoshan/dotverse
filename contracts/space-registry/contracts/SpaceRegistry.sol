// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

import "./ISpaceRegistry.sol";

interface IDotnsRegistrySubnode {
    struct SubnodeRecordV07 {
        bytes32 parentNode;
        string subLabel;
        string parentLabel;
        address owner;
        bool persist;
    }

    function setSubnodeOwner(SubnodeRecordV07 calldata record) external returns (bytes32);
    function setResolver(bytes32 node, address newResolver) external;
}

/**
 * @title SpaceRegistry
 * @notice Deployed on Polkadot Asset Hub (pallet-revive) to store permanent
 *         manifest pointers, PoP-gated circles, and cross-origin verifiable JSON snapshots.
 */
contract SpaceRegistry is ISpaceRegistry {
    error UnauthorizedOwner();
    error SubnameAlreadyTaken();
    error ProofOfPersonhoodRequired();
    error CircleNotFound();
    error CircleFull();
    error AlreadyCircleMember();

    address public immutable registrarAdmin;
    address public dotnsRegistry;
    address public dotnsContentResolver;
    string public defaultParentLabel;

    mapping(bytes32 => SpaceRecord) private spaces;
    mapping(bytes32 => bool) private spaceIndexed;
    bytes32[] private spaceNodes;

    mapping(address => bool) public popAttested;

    mapping(bytes32 => CircleRecord) private circles;
    bytes32[] private circleIds;
    mapping(bytes32 => mapping(address => bool)) public circleMembers;
    uint256 private circleNonce;

    mapping(bytes32 => string) private contentBlobs;
    mapping(bytes32 => address) public contentBlobOwners;

    constructor(
        address initialAdmin,
        address initialDotnsRegistry,
        address initialContentResolver,
        string memory initialParentLabel
    ) {
        registrarAdmin = initialAdmin;
        dotnsRegistry = initialDotnsRegistry;
        dotnsContentResolver = initialContentResolver;
        defaultParentLabel = initialParentLabel;
        popAttested[initialAdmin] = true;
    }

    function setDotnsConfig(
        address newRegistry,
        address newContentResolver,
        string calldata newParentLabel
    ) external {
        if (msg.sender != registrarAdmin) revert UnauthorizedOwner();
        dotnsRegistry = newRegistry;
        dotnsContentResolver = newContentResolver;
        defaultParentLabel = newParentLabel;
    }

    function setPersonhoodAttestation(address account, bool verified) external {
        if (msg.sender != registrarAdmin && msg.sender != account) {
            revert UnauthorizedOwner();
        }
        popAttested[account] = verified;
    }

    function registerSubname(
        bytes32 parentNode,
        string calldata label,
        address owner,
        string calldata initialManifestUri,
        bytes32 interestsBloom
    ) external override returns (bytes32 subNode) {
        bytes32 labelHash = keccak256(bytes(label));
        subNode = keccak256(abi.encodePacked(parentNode, labelHash));
        if (spaces[subNode].owner != address(0) && spaces[subNode].owner != owner) {
            revert SubnameAlreadyTaken();
        }

        string memory fullDotName = bytes(defaultParentLabel).length > 0
            ? string.concat(label, ".", defaultParentLabel, ".dot")
            : label;

        uint64 nowTs = uint64(block.timestamp);
        spaces[subNode] = SpaceRecord({
            owner: owner,
            dotNode: subNode,
            dotName: fullDotName,
            manifestUri: initialManifestUri,
            interestsBloom: interestsBloom,
            popVerified: popAttested[owner],
            updatedAt: nowTs
        });
        if (!spaceIndexed[subNode]) {
            spaceIndexed[subNode] = true;
            spaceNodes.push(subNode);
        }

        if (dotnsRegistry != address(0) && bytes(defaultParentLabel).length > 0) {
            try IDotnsRegistrySubnode(dotnsRegistry).setSubnodeOwner(
                IDotnsRegistrySubnode.SubnodeRecordV07({
                    parentNode: parentNode,
                    subLabel: label,
                    parentLabel: defaultParentLabel,
                    owner: owner,
                    persist: true
                })
            ) {} catch {}
        }

        emit SubnameRegistered(parentNode, subNode, label, owner);
        emit SpacePointerUpdated(subNode, initialManifestUri, interestsBloom, nowTs);
    }

    function updateSpacePointer(
        bytes32 dotNode,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) external override {
        _upsertSpace(dotNode, "", manifestUri, interestsBloom);
    }

    function updateSpaceWithName(
        bytes32 dotNode,
        string calldata dotName,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) external override {
        _upsertSpace(dotNode, dotName, manifestUri, interestsBloom);
    }

    function _upsertSpace(
        bytes32 dotNode,
        string memory dotName,
        string calldata manifestUri,
        bytes32 interestsBloom
    ) internal {
        SpaceRecord storage rec = spaces[dotNode];
        if (rec.owner == address(0)) {
            rec.owner = msg.sender;
            rec.dotNode = dotNode;
        } else if (rec.owner != msg.sender && msg.sender != registrarAdmin) {
            revert UnauthorizedOwner();
        }
        if (bytes(dotName).length > 0) {
            rec.dotName = dotName;
        }
        uint64 nowTs = uint64(block.timestamp);
        rec.manifestUri = manifestUri;
        rec.interestsBloom = interestsBloom;
        rec.popVerified = popAttested[rec.owner];
        rec.updatedAt = nowTs;

        if (!spaceIndexed[dotNode]) {
            spaceIndexed[dotNode] = true;
            spaceNodes.push(dotNode);
        }

        emit SpacePointerUpdated(dotNode, manifestUri, interestsBloom, nowTs);
    }

    function getSpaceRecord(
        bytes32 dotNode
    ) external view override returns (SpaceRecord memory) {
        return spaces[dotNode];
    }

    function getSpaceCount() external view returns (uint256) {
        return spaceNodes.length;
    }

    function listSpaces(
        uint256 offset,
        uint256 limit
    ) external view override returns (SpaceRecord[] memory result) {
        uint256 total = spaceNodes.length;
        if (offset >= total || limit == 0) {
            return new SpaceRecord[](0);
        }
        uint256 end = offset + limit;
        if (end > total) end = total;
        uint256 count = end - offset;
        result = new SpaceRecord[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = spaces[spaceNodes[offset + i]];
        }
    }

    function createCircle(
        string calldata name,
        string calldata topicTag,
        bool requirePoP,
        uint32 maxMembers
    ) external override returns (bytes32 circleId) {
        if (requirePoP && !popAttested[msg.sender]) {
            revert ProofOfPersonhoodRequired();
        }
        circleNonce += 1;
        circleId = keccak256(abi.encodePacked(msg.sender, name, circleNonce));
        uint64 nowTs = uint64(block.timestamp);

        circles[circleId] = CircleRecord({
            circleId: circleId,
            creator: msg.sender,
            name: name,
            topicTag: topicTag,
            requirePoP: requirePoP,
            maxMembers: maxMembers,
            memberCount: 1,
            createdAt: nowTs
        });
        circleIds.push(circleId);
        circleMembers[circleId][msg.sender] = true;

        emit CircleCreated(circleId, msg.sender, name, requirePoP);
        emit CircleJoined(circleId, msg.sender);
    }

    function joinCircle(bytes32 circleId) external override {
        CircleRecord storage c = circles[circleId];
        if (c.creator == address(0)) revert CircleNotFound();
        if (c.requirePoP && !popAttested[msg.sender]) {
            revert ProofOfPersonhoodRequired();
        }
        if (circleMembers[circleId][msg.sender]) revert AlreadyCircleMember();
        if (c.memberCount >= c.maxMembers) revert CircleFull();

        circleMembers[circleId][msg.sender] = true;
        c.memberCount += 1;
        emit CircleJoined(circleId, msg.sender);
    }

    function listCircles(
        uint256 offset,
        uint256 limit
    ) external view override returns (CircleRecord[] memory result) {
        uint256 total = circleIds.length;
        if (offset >= total || limit == 0) {
            return new CircleRecord[](0);
        }
        uint256 end = offset + limit;
        if (end > total) end = total;
        uint256 count = end - offset;
        result = new CircleRecord[](count);
        for (uint256 i = 0; i < count; i++) {
            result[i] = circles[circleIds[offset + i]];
        }
    }

    function putContentBlob(
        bytes32 uriHash,
        string calldata jsonPayload
    ) external override {
        address existingOwner = contentBlobOwners[uriHash];
        if (existingOwner != address(0) && existingOwner != msg.sender && msg.sender != registrarAdmin) {
            revert UnauthorizedOwner();
        }
        contentBlobOwners[uriHash] = msg.sender;
        contentBlobs[uriHash] = jsonPayload;
        emit ContentBlobStored(uriHash, msg.sender);
    }

    function getContentBlob(
        bytes32 uriHash
    ) external view override returns (string memory) {
        return contentBlobs[uriHash];
    }
}
