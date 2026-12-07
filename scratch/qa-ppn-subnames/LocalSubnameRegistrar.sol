// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

interface ILocalDotnsRegistry {
    struct SubnodeRecord { bytes32 parentNode; string subLabel; string parentLabel; address owner; bool persist; }
    struct SubnodeResolverRecord { bytes32 parentNode; string subLabel; string parentLabel; address resolver; }
    function owner(bytes32 node) external view returns (address);
    function setSubnodeOwner(SubnodeRecord calldata record) external returns (bytes32);
    function setSubnodeResolver(SubnodeResolverRecord calldata record) external;
}

/// @dev An isolated PPN fixture for dotversehub30.testnet. No privileged entry points.
contract LocalSubnameRegistrar {
    error InvalidLabel();
    error NameTaken();

    string public constant parentLabel = "dotversehub30";
    bytes32 public immutable parentNode;
    ILocalDotnsRegistry public immutable registry;
    address public immutable resolver;

    constructor(ILocalDotnsRegistry registry_, bytes32 parentNode_, address resolver_) {
        registry = registry_;
        parentNode = parentNode_;
        resolver = resolver_;
    }

    function claim(string calldata label) external returns (bytes32 node) {
        bytes memory raw = bytes(label);
        if (raw.length < 3 || raw.length > 32) revert InvalidLabel();
        for (uint256 i; i < raw.length; ++i) {
            bytes1 c = raw[i];
            if (!(c >= 0x61 && c <= 0x7a || c >= 0x30 && c <= 0x39)) revert InvalidLabel();
        }
        node = keccak256(abi.encodePacked(parentNode, keccak256(raw)));
        address previous = registry.owner(node);
        if (previous == msg.sender) return node;
        if (previous != address(0)) revert NameTaken();
        registry.setSubnodeOwner(ILocalDotnsRegistry.SubnodeRecord(parentNode, label, parentLabel, msg.sender, true));
        registry.setSubnodeResolver(ILocalDotnsRegistry.SubnodeResolverRecord(parentNode, label, parentLabel, resolver));
    }
}
