// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {BannsVault} from "./BannsVault.sol";

interface IMintable {
    function mint(address to, uint256 amount) external;
}

/// @title BannsTestnetFactory
/// @notice One transaction gives a tester their own BannsVault on a testnet: the caller becomes
///         the owner, the vault is filled with mock stablecoin, the mock venue and one market are allowlisted,
///         and any BNB sent along is passed to the agent key so it can pay for gas.
/// @dev    Testnet only. It mints a mock token freely, which no real deployment could do.
contract BannsTestnetFactory {
    uint256 public constant STARTING_BALANCE = 1000 ether;
    /// @notice The one market the mock venue is allowlisted for.
    bytes32 public constant MARKET = keccak256("ETH-USD");

    IERC20 public immutable token;
    address public immutable venue;
    mapping(address => address) public vaultOf;

    event VaultCreated(address indexed owner, address vault, address agent);

    error GasNotForwarded();

    constructor(IERC20 token_, address venue_) {
        token = token_;
        venue = venue_;
    }

    function create(address agent, uint256 perTxLimit, uint256 dailyLimit) external payable returns (address) {
        // The factory owns the vault only for the length of this call, to do the set-up.
        BannsVault vault = new BannsVault(token, address(this), agent, perTxLimit, dailyLimit);
        vault.setVenue(venue, true);
        vault.setMarket(venue, MARKET, true);
        vault.setOwner(msg.sender);
        IMintable(address(token)).mint(address(vault), STARTING_BALANCE);
        vaultOf[msg.sender] = address(vault);
        emit VaultCreated(msg.sender, address(vault), agent);
        if (msg.value != 0) {
            (bool ok,) = agent.call{value: msg.value}("");
            if (!ok) revert GasNotForwarded();
        }
        return address(vault);
    }
}
