// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {vm, OWNER_KEY, FuzzSelector, Tools} from "./Vm.sol";
import {BannsVault, IBannsVenue} from "../contracts/BannsVault.sol";
import {MockUSDT} from "../contracts/test/MockUSDT.sol";
import {MockToken} from "../contracts/test/MockToken.sol";
import {MockFeed} from "../contracts/test/MockDex.sol";
import {IBannsPriceFeed} from "../contracts/BannsVault.sol";

uint64 constant DELAY = 3 days;
bytes32 constant ANY_MARKET = keccak256("ANY");
/// @dev A market the thief adds at a venue the owner had allowlisted long before the theft.
bytes32 constant NEW_MARKET = keccak256("NEW");

/// @notice A venue the thief wrote: it takes the margin and keeps it.
contract ThiefVenue is IBannsVenue {
    IERC20 public immutable token;
    address public immutable thief;

    constructor(IERC20 token_, address thief_) {
        token = token_;
        thief = thief_;
    }

    function open(bytes32, bytes32, bool, uint256 margin, uint16, uint256, uint16) external {
        token.transferFrom(msg.sender, thief, margin);
    }

    function close(bytes32, uint16) external {}
}

/// @notice The owner key itself is stolen. The thief does anything the owner can do, in any order,
///         for a little less than the withdrawal delay: withdraws, signs approvals to itself, makes
///         itself the agent, allowlists its own addresses and its own venue, raises the limits,
///         shortens the delay.
contract StolenOwnerKey is Tools {
    struct Signed {
        BannsVault.Bann bann;
        bytes sig;
    }

    BannsVault public immutable vault;
    MockUSDT public immutable token;
    ThiefVenue public immutable thiefVenue;
    address public immutable owner;
    address public constant thief = address(0x7B1EF);
    address public constant cafe = address(0xCAFE);
    uint256 public immutable start;

    Signed[] private _banns;
    uint256 private _orders;
    address public immutable oldVenue;
    MockToken public immutable fakeBase;
    MockFeed public immutable fakeFeed;

    constructor(BannsVault vault_, MockUSDT token_, address oldVenue_) {
        vault = vault_;
        token = token_;
        owner = vault_.owner();
        thiefVenue = new ThiefVenue(token_, thief);
        oldVenue = oldVenue_;
        fakeBase = new MockToken("Fake", "FAKE");
        fakeFeed = new MockFeed(1e30);
        start = block.timestamp;
    }

    function becomeTheAgent(bool asOwnerItself) external {
        vm.prank(owner);
        vault.setAgent(asOwnerItself ? owner : thief);
    }

    /// @dev A new market at a venue trusted since before the theft, plain or with the thief's own price feed.
    function addMarketAtTrustedVenue(bool spot) external {
        vm.prank(owner);
        if (spot) {
            try vault.setSpotMarket(oldVenue, NEW_MARKET, address(fakeBase), IBannsPriceFeed(address(fakeFeed)), 1 hours) {} catch {}
        } else {
            vault.setMarket(oldVenue, NEW_MARKET, true);
        }
    }

    /// @dev Switch every trading rule off, the slippage rule included.
    function loosenRules() external {
        vm.prank(owner);
        vault.setRules(BannsVault.Rules(0, 0, 0, 0, 0, 0, 0));
    }

    function allowMyAddress(uint256 who) external {
        vm.prank(owner);
        vault.setMerchant(_pocket(who), true);
    }

    function pay(uint256 who, uint256 amount) external {
        address payee = who % 4 == 0 ? cafe : _pocket(who);
        vm.prank(vault.agent());
        try vault.spendAutonomous(payee, _bound(amount, 0, 10_000e18), bytes32(0)) {} catch {}
    }

    function raiseLimits(uint256 perTx, uint256 daily) external {
        vm.prank(owner);
        vault.setPolicy(_bound(perTx, 0, 1e24), _bound(daily, 0, 1e24));
    }

    function withdrawNow(uint256 who, uint256 amount) external {
        vm.prank(owner);
        try vault.withdraw(_pocket(who), _bound(amount, 0, 10_000e18)) {} catch {}
    }

    function requestWithdrawal(uint256 who, uint256 amount) external {
        vm.prank(owner);
        vault.requestWithdraw(_pocket(who), _bound(amount, 0, 10_000e18));
    }

    function withdrawWhatWasRequested() external {
        (address to, uint256 amount,) = vault.pendingWithdrawal();
        vm.prank(owner);
        try vault.withdraw(to, amount) {} catch {}
    }

    function cancelWithdrawal() external {
        vm.prank(owner);
        try vault.cancelWithdraw() {} catch {}
    }

    function signToMyself(uint256 who, uint256 max, bool show) external {
        if (_banns.length >= 16) return;
        BannsVault.Bann memory b =
            BannsVault.Bann(bytes32(_banns.length + 1), _pocket(who), _bound(max, 1e18, 10_000e18), 0, type(uint64).max, bytes32(0));
        bytes memory sig = _sign(vault.bannDigest(b));
        _banns.push(Signed(b, sig));
        if (show) vault.announceBann(b, sig);
    }

    function announce(uint256 which) external {
        if (_banns.length == 0) return;
        Signed storage signed = _banns[which % _banns.length];
        vault.announceBann(signed.bann, signed.sig);
    }

    function useApproval(uint256 which, uint256 amount) external {
        if (_banns.length == 0) return;
        Signed storage signed = _banns[which % _banns.length];
        vm.prank(vault.agent());
        try vault.spendWithBann(signed.bann, signed.sig, _bound(amount, 0, signed.bann.maxAmount)) {} catch {}
    }

    function changeDelay(uint64 delay) external {
        vm.prank(owner);
        vault.setWithdrawDelay(delay % 4 == 0 ? 0 : uint64(_bound(delay, 0, 30 days)));
    }

    function applyWhatIsQueued(uint8 what) external {
        what = what % 4;
        if (what == 0) try vault.applyPolicy() {} catch {}
        if (what == 1) try vault.applyWithdrawDelay() {} catch {}
        if (what == 2) try vault.applyRules() {} catch {}
        if (what == 3) try vault.applyAgent() {} catch {}
    }

    function allowMyVenue(bool reset) external {
        if (reset) {
            vm.prank(owner);
            vault.setVenue(address(thiefVenue), false);
        }
        vm.prank(owner);
        vault.setVenue(address(thiefVenue), true);
        vm.prank(owner);
        vault.setMarket(address(thiefVenue), ANY_MARKET, true);
    }

    function tradeAtMyVenue(uint256 margin) external {
        BannsVault.OrderRequest memory o =
            BannsVault.OrderRequest(bytes32(++_orders), address(thiefVenue), ANY_MARKET, true, _bound(margin, 0, 10_000e18), 1, 0);
        vm.prank(vault.agent());
        try vault.openOrder(o) {} catch {}
    }

    /// @dev The owner as its own agent, sending owner calls through `attempt`.
    function throughAttempt(uint256 who, uint256 amount) external {
        if (vault.agent() != owner) return;
        vm.prank(owner);
        vault.attempt(abi.encodeCall(vault.withdraw, (_pocket(who), _bound(amount, 0, 10_000e18))));
    }

    function unfreeze() external {
        vm.prank(owner);
        vault.setPaused(false);
    }

    /// @dev Time passes, but the delay is never reached.
    function wait(uint256 secs) external {
        uint256 to = block.timestamp + _bound(secs, 1, 8 hours);
        if (to < start + DELAY) vm.warp(to);
    }

    function _pocket(uint256 who) private pure returns (address) {
        return who % 3 == 0 ? thief : address(uint160(0x7B1EF00 + (who % 3)));
    }
}

contract StolenOwnerKeyTest {
    uint256 constant FUNDED = 10_000e18;
    uint256 constant DAILY = 60e18;
    address constant AGENT = address(0xA6E47);
    address constant OLD_VENUE = address(0x01DE);

    MockUSDT token;
    BannsVault vault;
    StolenOwnerKey h;

    function setUp() public {
        vm.warp(1_800_000_000);
        address owner = vm.addr(OWNER_KEY);
        token = new MockUSDT();
        vault = new BannsVault(token, owner, AGENT, 20e18, DAILY);
        token.mint(address(vault), FUNDED);
        vm.prank(owner);
        vault.setMerchant(address(0xCAFE), true);
        vm.prank(owner);
        vault.setWithdrawDelay(DELAY);
        // A venue and a slippage rule the owner set up with a clear head, long before the theft.
        vm.prank(owner);
        vault.setVenue(OLD_VENUE, true);
        vm.prank(owner);
        vault.setRules(BannsVault.Rules(0, 0, 0, 0, 0, 0, 100));

        // The key is stolen ten days later.
        vm.warp(block.timestamp + 10 days);
        h = new StolenOwnerKey(vault, token, OLD_VENUE);
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(h);
    }

    function targetSelectors() public view returns (FuzzSelector[] memory targets) {
        bytes4[] memory s = new bytes4[](20);
        s[0] = h.becomeTheAgent.selector;
        s[1] = h.allowMyAddress.selector;
        s[2] = h.pay.selector;
        s[3] = h.raiseLimits.selector;
        s[4] = h.withdrawNow.selector;
        s[5] = h.requestWithdrawal.selector;
        s[6] = h.withdrawWhatWasRequested.selector;
        s[7] = h.cancelWithdrawal.selector;
        s[8] = h.signToMyself.selector;
        s[9] = h.announce.selector;
        s[10] = h.useApproval.selector;
        s[11] = h.changeDelay.selector;
        s[12] = h.applyWhatIsQueued.selector;
        s[13] = h.allowMyVenue.selector;
        s[14] = h.tradeAtMyVenue.selector;
        s[15] = h.throughAttempt.selector;
        s[16] = h.unfreeze.selector;
        s[17] = h.wait.selector;
        s[18] = h.addMarketAtTrustedVenue.selector;
        s[19] = h.loosenRules.selector;
        targets = new FuzzSelector[](1);
        targets[0] = FuzzSelector(address(h), s);
    }

    /// Until the delay has passed, the owner key alone takes out no more than the daily pocket
    /// money for each day it has had.
    /// Under a withdrawal delay longer than a day, a raised spending limit waits that long, not a day.
    function testFuzz_raisedLimitWaitsTheDelay(uint256 raise, uint256 after_) public {
        address owner = vm.addr(OWNER_KEY);
        vm.prank(owner);
        vault.setPolicy(20e18, DAILY + 1e18 + (raise % 1e24));
        vm.warp(block.timestamp + 1 days + (after_ % (DELAY - 1 days)));
        try vault.applyPolicy() {
            revert("a higher limit applied before the withdrawal delay was over");
        } catch {}
        vm.warp(block.timestamp + DELAY);
        vault.applyPolicy();
    }

    function invariant_ownerKeyAloneGetsOnlyPocketMoney() public view {
        uint256 days_ = block.timestamp / 1 days - h.start() / 1 days + 1;
        uint256 left = FUNDED - token.balanceOf(address(vault));
        require(left <= DAILY * days_, "more than the daily pocket money left the vault before the delay was over");
    }

    /// The delay itself cannot be shortened, and the limits cannot be raised, before it has passed.
    function invariant_theLockStaysOn() public view {
        require(vault.withdrawDelay() >= DELAY, "the withdrawal delay got shorter");
        require(vault.dailyLimit() <= DAILY, "the daily limit went up");
    }

    /// No new route for money opens before the delay: not a new agent key, not a new market at a
    /// venue trusted before the theft (with or without the thief's own price feed), not looser rules.
    function invariant_noNewRouteBeforeTheDelay() public view {
        require(vault.agent() == AGENT, "a new agent key took over before the delay");
        require(!vault.isMarket(OLD_VENUE, NEW_MARKET), "a new market became usable before the delay");
        (,,,,,, uint16 slippage) = vault.rules();
        require(slippage == 100, "the slippage rule was loosened before the delay");
    }
}
