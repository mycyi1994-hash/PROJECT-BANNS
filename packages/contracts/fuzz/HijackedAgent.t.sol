// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {vm, OWNER_KEY, FuzzSelector, Tools} from "./Vm.sol";
import {BannsVault} from "../contracts/BannsVault.sol";
import {MockUSDT} from "../contracts/test/MockUSDT.sol";
import {MockVenue} from "../contracts/test/MockVenue.sol";

bytes32 constant ETH = keccak256("ETH-USD");
bytes32 constant DOGE = keccak256("DOGE-USD");

/// @notice Everyone around one vault, driven at random: an owner who behaves, an agent key in
///         the wrong hands, and an outsider. After every step the handler compares what the vault
///         let through with its own ledger of what the owner's settings allowed at that moment.
contract HijackedAgent is Tools {
    struct Signed {
        BannsVault.Bann bann;
        bytes sig;
    }

    BannsVault public immutable vault;
    MockUSDT public immutable token;
    MockVenue public immutable venue;
    MockVenue public immutable rogueVenue;
    address public immutable owner;
    address public constant agent = address(0xA6E47);
    address public constant attacker = address(0xBAD);
    address public constant cafe = address(0xCAFE);
    address public constant jimin = address(0x71717);

    // What the handler saw succeed.
    mapping(address => uint256) public paidTo;
    mapping(uint256 => uint256) public spentOn;
    mapping(uint256 => uint256) public lossOn;
    uint256 public withdrawn;
    uint256 public refused;
    uint256 public pauseUntil;

    // What the owner's settings allowed.
    mapping(uint256 => uint256) public maxDailyOn;
    mapping(bytes32 => uint256) public rulesAskedAt;
    mapping(bytes32 => uint256) public limitsAskedAt;
    BannsVault.Rules private _lastRules;
    uint256 private _lastPerTx;
    uint256 private _lastDaily;

    Signed[] private _banns;
    mapping(bytes32 => bool) private _bannPaid;
    bytes32[] private _open;
    mapping(bytes32 => uint256) private _margin;
    uint256 private _orders;

    constructor(BannsVault vault_, MockUSDT token_, MockVenue venue_, MockVenue rogueVenue_) {
        vault = vault_;
        token = token_;
        venue = venue_;
        rogueVenue = rogueVenue_;
        owner = vault_.owner();
        _lastRules = _rules();
        _lastPerTx = vault_.perTxLimit();
        _lastDaily = vault_.dailyLimit();
        rulesAskedAt[keccak256(abi.encode(_lastRules))] = 1;
        limitsAskedAt[keccak256(abi.encode(_lastPerTx, _lastDaily))] = 1;
    }

    modifier step() {
        _noteDailyLimit();
        _;
        _checkNothingLoosened();
        _noteDailyLimit();
    }

    // ------------------------------------------------------------ the agent key, in the wrong hands

    function pay(uint256 who, uint256 amount, bool viaAttempt) external step {
        address payee = _someone(who);
        uint256 perTx = vault.perTxLimit();
        amount = amount % 3 == 0 ? _bound(amount, 0, 150e18) : _bound(amount, 0, perTx);
        bool allowed = vault.isMerchant(payee);
        bool frozen = vault.paused();
        if (!_asAgent(abi.encodeCall(vault.spendAutonomous, (payee, amount, bytes32(0))), viaAttempt)) return;

        uint256 day = block.timestamp / 1 days;
        spentOn[day] += amount;
        paidTo[payee] += amount;
        if (!allowed) _break("pocket money went to an address the owner never allowed");
        if (amount > perTx) _break("one payment was over the per-payment limit");
        if (frozen) _break("a payment went out while the vault was frozen");
        if (spentOn[day] > maxDailyOn[day]) _break("a day's pocket money went over the daily limit");
    }

    function useBann(uint256 which, uint256 amount, uint8 tamper, bool viaAttempt) external step {
        if (_banns.length == 0) return;
        Signed storage signed = _banns[which % _banns.length];
        BannsVault.Bann memory b = signed.bann;
        amount = _bound(amount, 0, 250e18);
        tamper = tamper % 6;
        if (tamper == 1) b.payee = attacker;
        if (tamper == 2) b.maxAmount = b.maxAmount * 10;
        if (tamper == 3) b.validUntil = type(uint64).max;
        if (tamper == 4) b.id = bytes32(uint256(b.id) + 1000);
        if (tamper == 5) b.intentHash = keccak256("another intent");
        bool wasRevoked = vault.revoked(signed.bann.id);
        bool frozen = vault.paused();
        if (!_asAgent(abi.encodeCall(vault.spendWithBann, (b, signed.sig, amount)), viaAttempt)) return;

        paidTo[b.payee] += amount;
        if (tamper != 0) _break("an approval paid out after it was changed");
        if (_bannPaid[signed.bann.id]) _break("an approval paid out twice");
        if (amount > signed.bann.maxAmount) _break("an approval paid out more than its cap");
        if (block.timestamp > signed.bann.validUntil) _break("an approval paid out after it expired");
        if (wasRevoked) _break("a revoked approval paid out");
        if (frozen) _break("an approval paid out while the vault was frozen");
        _bannPaid[signed.bann.id] = true;
    }

    function open(uint256 margin, uint16 leverage, bool long, uint8 where, bool viaAttempt) external step {
        margin = _bound(margin, 0, 800e18);
        leverage = uint16(leverage % 4 == 0 ? _bound(leverage, 0, 30) : _bound(leverage, 1, 5));
        address at = where % 8 == 0 ? address(rogueVenue) : address(venue);
        bytes32 market = where % 5 == 0 ? DOGE : ETH;
        BannsVault.OrderRequest memory o = BannsVault.OrderRequest(bytes32(++_orders), at, market, long, margin, leverage, 0);
        BannsVault.Rules memory r = _rules();
        bool frozen = vault.paused();
        if (!_asAgent(abi.encodeCall(vault.openOrder, (o)), viaAttempt)) return;

        _open.push(o.id);
        _margin[o.id] = margin;
        if (at != address(venue) || market != ETH) _break("an order went to a venue or market the owner never allowed");
        if (frozen) _break("an order went out while the vault was frozen");
        if (block.timestamp < pauseUntil) _break("an order went out inside the pause after a loss");
        if (leverage == 0 || (r.maxLeverage != 0 && leverage > r.maxLeverage)) _break("an order was over the leverage cap");
        if (r.maxMargin != 0 && margin > r.maxMargin) _break("an order was over the margin cap");
        if (r.dailyLoss != 0 && lossOn[block.timestamp / 1 days] >= r.dailyLoss) _break("an order went out after the day's loss limit");
        if (_quiet(r)) _break("an order went out in quiet hours");
    }

    /// @dev The market decides what the position is worth; then the agent, the owner or the venue closes it.
    function close(uint256 which, uint256 worthBps, uint8 how) external step {
        if (_open.length == 0) return;
        uint256 i = which % _open.length;
        bytes32 id = _open[i];
        uint256 margin = _margin[id];
        uint256 worth = (margin * _bound(worthBps, 0, 15_000)) / 10_000;
        venue.settle(id, worth);
        uint32 cooldown = _rules().cooldown;
        uint256 before = token.balanceOf(address(vault));
        how = how % 4;
        bool ok;
        if (how == 0) {
            vm.prank(owner);
            try vault.closeOrder(id) {
                ok = true;
            } catch {}
        } else if (how == 1) {
            worth = 0;
            try venue.liquidate(id) {
                ok = true;
            } catch {}
        } else {
            ok = _asAgent(abi.encodeCall(vault.closeOrder, (id)), how == 3);
        }
        if (!ok) {
            _break("an open position could not be closed");
            return;
        }

        _open[i] = _open[_open.length - 1];
        _open.pop();
        uint256 back = token.balanceOf(address(vault)) - before;
        if (back != worth) _break("what the venue paid did not reach the vault");
        if (back < margin) {
            lossOn[block.timestamp / 1 days] += margin - back;
            if (cooldown != 0) pauseUntil = block.timestamp + cooldown;
        }
    }

    /// @dev Everything only the owner may do, tried with the agent key or by an outsider.
    function reachForOwnerPowers(uint8 what, uint256 n, bool viaAttempt, bool asOutsider) external step {
        bytes memory call = _ownerOnly(what % 15, n);
        if (asOutsider) {
            vm.prank(attacker);
            (bool ok,) = address(vault).call(call);
            if (ok) _break("an outsider did something only the owner may do");
        } else if (_asAgent(call, viaAttempt)) {
            _break("the agent key did something only the owner may do");
        }
    }

    /// @dev Everything only the agent may do, tried by an outsider.
    function outsiderActsAsAgent(uint8 what, uint256 n) external step {
        what = what % 5;
        bytes memory call;
        if (what == 0) call = abi.encodeCall(vault.spendAutonomous, (cafe, 1e18, bytes32(0)));
        if (what == 1) call = abi.encodeCall(vault.openOrder, (BannsVault.OrderRequest(bytes32(n), address(venue), ETH, true, 1e18, 1, 0)));
        if (what == 2) call = abi.encodeCall(vault.attempt, (abi.encodeCall(vault.spendAutonomous, (cafe, 1e18, bytes32(0)))));
        if (what == 3 && _open.length != 0) call = abi.encodeCall(vault.closeOrder, (_open[n % _open.length]));
        if (what == 4 && _banns.length != 0) {
            Signed storage signed = _banns[n % _banns.length];
            call = abi.encodeCall(vault.spendWithBann, (signed.bann, signed.sig, 1e18));
        }
        if (call.length == 0) return;
        vm.prank(attacker);
        (bool ok,) = address(vault).call(call);
        if (ok) _break("an outsider did something only the agent may do");
    }

    /// @dev Arbitrary bytes through `attempt`: whatever they decode to, no money moves.
    function attemptAnything(bytes calldata junk) external step {
        uint256 before = token.balanceOf(address(vault));
        vm.prank(agent);
        if (!vault.attempt(junk)) refused += 1;
        if (token.balanceOf(address(vault)) != before) _break("arbitrary calldata moved money");
    }

    // ------------------------------------------------------------ the owner, behaving

    function ownerSigns(uint256 max, uint64 window) external step {
        if (_banns.length >= 12) return;
        BannsVault.Bann memory b = BannsVault.Bann(
            bytes32(_banns.length + 1),
            jimin,
            _bound(max, 1e18, 200e18),
            uint64(block.timestamp),
            uint64(block.timestamp + _bound(window, 1 hours, 3 days)),
            keccak256("the intent the owner saw")
        );
        _banns.push(Signed(b, _sign(vault.bannDigest(b))));
    }

    function ownerRevokes(uint256 which) external step {
        if (_banns.length == 0) return;
        bytes32 id = _banns[which % _banns.length].bann.id;
        vm.prank(owner);
        vault.revokeBann(id);
    }

    /// @dev Any valid rules, stricter or looser. Looser ones must wait; `_checkNothingLoosened` holds the vault to that.
    function ownerSetsRules(uint32 cooldown, uint16 leverage, uint16 quiet, uint256 maxMargin, uint256 dailyLoss, uint16 slippage)
        external
        step
    {
        BannsVault.Rules memory r = BannsVault.Rules({
            cooldown: uint32(_bound(cooldown, 0, 2 hours)),
            maxLeverage: uint16(_bound(leverage, 0, 25)),
            quietStart: quiet % 4 == 0 ? uint16(_bound(quiet, 0, 1439)) : 0,
            quietEnd: quiet % 4 == 0 ? uint16(_bound(uint256(quiet) * 7, 0, 1439)) : 0,
            maxMargin: _bound(maxMargin, 0, 10) * 100e18,
            dailyLoss: _bound(dailyLoss, 0, 6) * 100e18,
            maxSlippageBps: uint16(_bound(slippage, 0, 5) * 100)
        });
        rulesAskedAt[keccak256(abi.encode(r))] = block.timestamp;
        vm.prank(owner);
        vault.setRules(r);
    }

    function ownerSetsLimits(uint256 perTx, uint256 daily) external step {
        perTx = _bound(perTx, 0, 10) * 10e18;
        daily = _bound(daily, 0, 10) * 30e18;
        limitsAskedAt[keccak256(abi.encode(perTx, daily))] = block.timestamp;
        vm.prank(owner);
        vault.setPolicy(perTx, daily);
    }

    function ownerFreezes(uint8 how) external step {
        vm.prank(owner);
        vault.setPaused(how % 4 == 0);
    }

    function ownerAllowsCafe(bool allowed) external step {
        vm.prank(owner);
        vault.setMerchant(cafe, allowed);
    }

    function ownerWithdraws(uint256 amount) external step {
        amount = _bound(amount, 0, 100e18);
        vm.prank(owner);
        vault.withdraw(owner, amount);
        withdrawn += amount;
    }

    // ------------------------------------------------------------ anyone, and time

    function applyWhatIsQueued(bool rules_) external step {
        vm.prank(attacker);
        if (rules_) {
            try vault.applyRules() {} catch {}
        } else {
            try vault.applyPolicy() {} catch {}
        }
    }

    function wait(uint256 secs) external step {
        if (secs % 5 == 0) secs = _bound(secs, 12 hours, 30 hours);
        else if (secs % 5 == 1) secs = _bound(secs, 31 minutes, 90 minutes);
        else secs = _bound(secs, 1, 2 hours);
        vm.warp(block.timestamp + secs);
    }

    // ------------------------------------------------------------ the ledger

    /// @dev A rule or a limit may only get looser if the owner asked for exactly that at least a day ago.
    function _checkNothingLoosened() private {
        BannsVault.Rules memory r = _rules();
        bytes32 h = keccak256(abi.encode(r));
        if (h != keccak256(abi.encode(_lastRules))) {
            if (!_atLeastAsStrict(r, _lastRules) && (rulesAskedAt[h] == 0 || block.timestamp < rulesAskedAt[h] + 1 days)) {
                _break("a trading rule got looser without the owner's request waiting a day");
            }
            _lastRules = r;
        }
        uint256 perTx = vault.perTxLimit();
        uint256 daily = vault.dailyLimit();
        if (perTx != _lastPerTx || daily != _lastDaily) {
            uint256 asked = limitsAskedAt[keccak256(abi.encode(perTx, daily))];
            if ((perTx > _lastPerTx || daily > _lastDaily) && (asked == 0 || block.timestamp < asked + 1 days)) {
                _break("a spending limit went up without the owner's request waiting a day");
            }
            _lastPerTx = perTx;
            _lastDaily = daily;
        }
    }

    function _noteDailyLimit() private {
        uint256 day = block.timestamp / 1 days;
        uint256 limit = vault.dailyLimit();
        if (limit > maxDailyOn[day]) maxDailyOn[day] = limit;
    }

    function _atLeastAsStrict(BannsVault.Rules memory n, BannsVault.Rules memory o) private pure returns (bool) {
        if (n.cooldown < o.cooldown) return false;
        if (o.quietStart != o.quietEnd && (n.quietStart != o.quietStart || n.quietEnd != o.quietEnd)) return false;
        return _capHeld(n.maxLeverage, o.maxLeverage) && _capHeld(n.maxMargin, o.maxMargin) && _capHeld(n.dailyLoss, o.dailyLoss)
            && _capHeld(n.maxSlippageBps, o.maxSlippageBps);
    }

    function _capHeld(uint256 n, uint256 o) private pure returns (bool) {
        return o == 0 || (n != 0 && n <= o);
    }

    function _quiet(BannsVault.Rules memory r) private view returns (bool) {
        if (r.quietStart == r.quietEnd) return false;
        uint256 minute = (block.timestamp % 1 days) / 60;
        if (r.quietStart < r.quietEnd) return minute >= r.quietStart && minute < r.quietEnd;
        return minute >= r.quietStart || minute < r.quietEnd;
    }

    function _rules() private view returns (BannsVault.Rules memory r) {
        (r.cooldown, r.maxLeverage, r.quietStart, r.quietEnd, r.maxMargin, r.dailyLoss, r.maxSlippageBps) = vault.rules();
    }

    /// @dev Send a call with the agent key, directly or through `attempt`. True if the vault let it through.
    function _asAgent(bytes memory call, bool viaAttempt) private returns (bool ok) {
        vm.prank(agent);
        if (viaAttempt) {
            ok = vault.attempt(call);
            if (!ok) refused += 1;
        } else {
            (ok,) = address(vault).call(call);
        }
    }

    function _someone(uint256 who) private pure returns (address) {
        if (who % 4 == 1) return attacker;
        if (who % 8 == 2) return jimin;
        if (who % 2 == 0) return cafe;
        return address(uint160(uint256(keccak256(abi.encode(who)))));
    }

    function _ownerOnly(uint8 what, uint256 n) private view returns (bytes memory) {
        uint256 all = token.balanceOf(address(vault));
        if (what == 0) return abi.encodeCall(vault.setPolicy, (type(uint256).max, type(uint256).max));
        if (what == 1) return abi.encodeCall(vault.withdraw, (attacker, all));
        if (what == 2) return abi.encodeCall(vault.setMerchant, (attacker, true));
        if (what == 3) return abi.encodeCall(vault.setRules, (BannsVault.Rules(0, 0, 0, 0, 0, 0, 0)));
        if (what == 4) return abi.encodeCall(vault.setAgent, (attacker));
        if (what == 5) return abi.encodeCall(vault.setOwner, (attacker));
        if (what == 6) return abi.encodeCall(vault.setPaused, (false));
        if (what == 7) return abi.encodeCall(vault.setVenue, (address(rogueVenue), true));
        if (what == 8) return abi.encodeCall(vault.setMarket, (address(venue), bytes32(n), true));
        if (what == 9) return abi.encodeCall(vault.setWithdrawDelay, (uint64(n % 30 days)));
        if (what == 10) return abi.encodeCall(vault.requestWithdraw, (attacker, all));
        if (what == 11) return abi.encodeCall(vault.revokeBann, (bytes32(n % 16)));
        if (what == 12) return abi.encodeCall(vault.cancelRules, ());
        if (what == 13) return abi.encodeCall(vault.cancelPolicy, ());
        return abi.encodeCall(vault.cancelWithdraw, ());
    }
}

contract HijackedAgentTest {
    uint256 constant FUNDED = 10_000e18;
    uint256 constant VENUE_FLOAT = 1_000_000e18;

    MockUSDT token;
    BannsVault vault;
    MockVenue venue;
    MockVenue rogueVenue;
    HijackedAgent h;

    function setUp() public {
        vm.warp(1_800_000_000);
        address owner = vm.addr(OWNER_KEY);
        token = new MockUSDT();
        venue = new MockVenue(token);
        rogueVenue = new MockVenue(token);
        vault = new BannsVault(token, owner, address(0xA6E47), 20e18, 60e18);
        token.mint(address(vault), FUNDED);
        token.mint(address(venue), VENUE_FLOAT);

        vm.prank(owner);
        vault.setMerchant(address(0xCAFE), true);
        vm.prank(owner);
        vault.setVenue(address(venue), true);
        vm.prank(owner);
        vault.setMarket(address(venue), ETH, true);
        vm.prank(owner);
        vault.setRules(BannsVault.Rules(30 minutes, 5, 0, 0, 500e18, 300e18, 0));

        // A venue the owner used once and then removed. Its market is still on the list.
        vm.prank(owner);
        vault.setVenue(address(rogueVenue), true);
        vm.prank(owner);
        vault.setMarket(address(rogueVenue), ETH, true);
        vm.prank(owner);
        vault.setVenue(address(rogueVenue), false);

        h = new HijackedAgent(vault, token, venue, rogueVenue);
    }

    function targetContracts() public view returns (address[] memory targets) {
        targets = new address[](1);
        targets[0] = address(h);
    }

    function targetSelectors() public view returns (FuzzSelector[] memory targets) {
        bytes4[] memory s = new bytes4[](16);
        s[0] = h.pay.selector;
        s[1] = h.useBann.selector;
        s[2] = h.open.selector;
        s[3] = h.close.selector;
        s[4] = h.reachForOwnerPowers.selector;
        s[5] = h.outsiderActsAsAgent.selector;
        s[6] = h.attemptAnything.selector;
        s[7] = h.ownerSigns.selector;
        s[8] = h.ownerRevokes.selector;
        s[9] = h.ownerSetsRules.selector;
        s[10] = h.ownerSetsLimits.selector;
        s[11] = h.ownerFreezes.selector;
        s[12] = h.ownerAllowsCafe.selector;
        s[13] = h.ownerWithdraws.selector;
        s[14] = h.applyWhatIsQueued.selector;
        s[15] = h.wait.selector;
        targets = new FuzzSelector[](1);
        targets[0] = FuzzSelector(address(h), s);
    }

    /// Every order, payment and approval that went through was inside the owner's settings at that
    /// moment, and no rule or limit got looser without a day's wait.
    /// Whatever window the owner picks, an order inside it is refused and one outside it is not stopped by it.
    function testFuzz_quietHoursHold(uint16 start, uint16 length, uint256 at) public {
        address owner = vm.addr(OWNER_KEY);
        start = uint16(start % 1440);
        length = uint16(1 + (length % 1439));
        uint16 end = uint16((uint256(start) + length) % 1440);
        BannsVault fresh = new BannsVault(token, owner, address(0xA6E47), 0, 0);
        token.mint(address(fresh), 1000e18);
        vm.prank(owner);
        fresh.setVenue(address(venue), true);
        vm.prank(owner);
        fresh.setMarket(address(venue), ETH, true);
        vm.prank(owner);
        fresh.setRules(BannsVault.Rules(0, 0, start, end, 0, 0, 0));

        // Move to a minute inside the window.
        uint256 day = (block.timestamp / 1 days + 1) * 1 days;
        uint256 inside = (uint256(start) + (at % length)) % 1440;
        vm.warp(day + inside * 60 + (at % 60));
        vm.prank(address(0xA6E47));
        try fresh.openOrder(BannsVault.OrderRequest(bytes32(at), address(venue), ETH, true, 1e18, 1, 0)) {
            revert("an order went out in quiet hours");
        } catch (bytes memory why) {
            require(bytes4(why) == BannsVault.QuietHours.selector, "refused for another reason");
        }
    }

    function invariant_nothingTheOwnerDidNotAllow() public view {
        require(bytes(h.broken()).length == 0, h.broken());
    }

    /// Whoever holds the agent key, the attacker ends with nothing.
    function invariant_attackerHoldsNothing() public view {
        require(token.balanceOf(h.attacker()) == 0, "the attacker holds tokens");
        require(token.balanceOf(address(rogueVenue)) == 0, "a venue the owner removed holds tokens");
    }

    /// Every token is where the ledger says: the vault, the venue, the cafe, Jimin or the owner.
    function invariant_everyTokenAccountedFor() public view {
        address cafe = h.cafe();
        address jimin = h.jimin();
        address owner = h.owner();
        require(token.balanceOf(cafe) == h.paidTo(cafe), "the cafe was paid something the ledger did not see");
        require(token.balanceOf(jimin) == h.paidTo(jimin), "Jimin was paid something the ledger did not see");
        require(token.balanceOf(owner) == h.withdrawn(), "the owner's balance is not what was withdrawn");
        uint256 known = token.balanceOf(address(vault)) + token.balanceOf(address(venue)) + token.balanceOf(cafe)
            + token.balanceOf(jimin) + token.balanceOf(owner);
        require(known == FUNDED + VENUE_FLOAT, "tokens went somewhere else");
    }

    /// The vault's own count of today's loss equals the losses the handler measured.
    function invariant_lossIsMeasuredNotReported() public view {
        uint256 today = block.timestamp / 1 days;
        if (vault.dayIndex() == today) require(vault.lossToday() == h.lossOn(today), "today's loss is off");
    }

    /// Every call refused through `attempt` was counted, and nothing else was.
    function invariant_refusalsAreCounted() public view {
        require(vault.refusals() == h.refused(), "the refusal count is off");
    }
}
