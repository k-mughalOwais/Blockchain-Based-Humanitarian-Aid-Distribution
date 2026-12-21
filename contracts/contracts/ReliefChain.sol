// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @title ReliefChain
/// @notice Escrows humanitarian donations and releases them only when a verified beneficiary
///         redeems a voucher at a verified vendor. No NGO or administrator can withdraw funds.
///
///         For every campaign, at all times:
///         raised == spent + reserved + refunded + available
contract ReliefChain is AccessControl, Pausable, ReentrancyGuard, EIP712 {
    using SafeERC20 for IERC20;

    // ------------------------------------------------------------------ types

    enum OrgKind { None, NGO, Vendor }
    enum OrgStatus { None, Pending, Approved, Rejected, Suspended }
    enum CampaignStatus { Pending, Active, Rejected, Completed, Cancelled }
    enum VoucherStatus { Active, Redeemed, Expired, Revoked }

    struct Organisation {
        address account;
        OrgKind kind;
        OrgStatus status;
        uint8 categories; // vendors: bitmask of the aid categories they may supply
        uint64 appliedAt;
        string name;
        string location;
        string details;
    }

    struct Campaign {
        uint256 id;
        address ngo;
        CampaignStatus status;
        uint8 categories; // bitmask of the categories this campaign may fund
        uint64 createdAt;
        uint64 deadline; // last moment donations are accepted
        uint128 goal;
        uint128 maxPerBeneficiary;
        uint128 raised;
        uint128 reserved; // locked in vouchers that have not been redeemed yet
        uint128 spent; // paid out to vendors
        uint128 refunded;
        uint32 donorCount;
        uint32 beneficiaryCount;
        string title;
        string location;
        string description;
    }

    struct Beneficiary {
        address account;
        address registeredBy;
        bool active;
        uint64 registeredAt;
        bytes32 idHash; // salted hash of an identity document, never the document itself
    }

    struct Voucher {
        uint256 id;
        uint256 campaignId;
        address beneficiary;
        uint8 category;
        VoucherStatus status;
        uint64 issuedAt;
        uint64 expiresAt;
        uint128 amount;
        uint128 redeemed;
    }

    // -------------------------------------------------------------- constants

    uint8 public constant CATEGORY_COUNT = 5; // Food, Water & hygiene, Medical, Shelter, Education
    uint8 private constant ALL_CATEGORIES = 31;
    uint256 public constant MAX_BATCH = 100;
    uint256 public constant MAX_VOUCHER_LIFETIME = 365 days;

    bytes32 public constant REDEMPTION_TYPEHASH = keccak256(
        "Redemption(uint256 voucherId,address vendor,uint256 amount,uint256 nonce,uint256 deadline)"
    );

    // ---------------------------------------------------------------- storage

    IERC20 public immutable token;

    mapping(address => Organisation) private _orgs;
    address[] private _orgList;
    Campaign[] private _campaigns;
    Voucher[] private _vouchers;
    mapping(address => Beneficiary) private _beneficiaries;
    address[] private _beneficiaryList;

    mapping(bytes32 idHash => address) public beneficiaryByIdHash;
    mapping(address beneficiary => uint256[]) private _vouchersOf;
    mapping(uint256 campaignId => mapping(address donor => uint256)) public donated;
    mapping(uint256 campaignId => mapping(address donor => uint256)) public refundedTo;
    mapping(uint256 campaignId => mapping(address beneficiary => uint256)) public allocated;
    mapping(uint256 campaignId => mapping(address beneficiary => bool)) private _served;
    mapping(address beneficiary => mapping(uint256 nonce => bool)) public nonceUsed;

    // ----------------------------------------------------------------- events

    event OrganisationApplied(address indexed account, OrgKind kind, string name);
    event OrganisationStatusChanged(address indexed account, OrgStatus status);
    event CampaignCreated(uint256 indexed campaignId, address indexed ngo, string title, uint256 goal);
    event CampaignStatusChanged(uint256 indexed campaignId, CampaignStatus status);
    event Donated(uint256 indexed campaignId, address indexed donor, uint256 amount);
    event BeneficiaryRegistered(address indexed beneficiary, address indexed ngo, bytes32 idHash);
    event BeneficiaryStatusChanged(address indexed beneficiary, bool active);
    event VoucherIssued(
        uint256 indexed campaignId, address indexed beneficiary, uint256 indexed voucherId,
        uint256 amount, uint8 category, uint64 expiresAt
    );
    event VoucherRedeemed(
        uint256 indexed campaignId, address indexed vendor, uint256 indexed voucherId,
        address beneficiary, uint256 amount, uint8 category
    );
    event VoucherReleased(
        uint256 indexed campaignId, uint256 indexed voucherId, uint256 amount, VoucherStatus status
    );
    event Refunded(uint256 indexed campaignId, address indexed donor, uint256 amount);
    event FieldReport(uint256 indexed campaignId, address indexed ngo, string message, bytes32 evidenceHash);

    // ----------------------------------------------------------------- errors

    error AlreadyRegistered();
    error NotApproved();
    error NotCampaignOwner();
    error InvalidInput();
    error InvalidStatus();
    error UnknownId();
    error CampaignNotActive();
    error CampaignEnded();
    error DuplicateIdentity();
    error BeneficiaryInactive();
    error InsufficientFunds();
    error BeneficiaryLimitExceeded();
    error CategoryNotAllowed();
    error VoucherNotActive();
    error VoucherExpired();
    error VoucherNotExpired();
    error AmountExceedsVoucher();
    error CodeExpired();
    error CodeAlreadyUsed();
    error InvalidSignature();
    error NothingToRefund();

    constructor(IERC20 token_, address admin) EIP712("ReliefChain", "1") {
        if (address(token_) == address(0) || admin == address(0)) revert InvalidInput();
        token = token_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // -------------------------------------------------------------- modifiers

    modifier onlyApproved(OrgKind kind) {
        _requireApproved(msg.sender, kind);
        _;
    }

    modifier campaignExists(uint256 id) {
        if (id >= _campaigns.length) revert UnknownId();
        _;
    }

    function _requireApproved(address account, OrgKind kind) private view {
        Organisation storage org = _orgs[account];
        if (org.kind != kind || org.status != OrgStatus.Approved) revert NotApproved();
    }

    // ---------------------------------------------------------- organisations

    /// @notice Apply to join as an NGO or a vendor. A rejected applicant may apply again.
    function applyAsOrganisation(
        OrgKind kind, string calldata name, string calldata location, string calldata details, uint8 categories
    ) external whenNotPaused {
        Organisation storage org = _orgs[msg.sender];
        if (org.status != OrgStatus.None && org.status != OrgStatus.Rejected) revert AlreadyRegistered();
        // Someone who receives aid must not also control or be paid by the programme.
        if (_beneficiaries[msg.sender].account != address(0)) revert AlreadyRegistered();
        if (kind == OrgKind.None || bytes(name).length == 0 || categories > ALL_CATEGORIES) revert InvalidInput();
        if (kind == OrgKind.Vendor && categories == 0) revert InvalidInput();

        if (org.account == address(0)) _orgList.push(msg.sender);
        _orgs[msg.sender] = Organisation({
            account: msg.sender,
            kind: kind,
            status: OrgStatus.Pending,
            categories: categories,
            appliedAt: uint64(block.timestamp),
            name: name,
            location: location,
            details: details
        });
        emit OrganisationApplied(msg.sender, kind, name);
    }

    /// @notice Approve, reject, suspend or reinstate an organisation.
    function setOrganisationStatus(address account, OrgStatus status) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Organisation storage org = _orgs[account];
        OrgStatus from = org.status;
        bool ok = (from == OrgStatus.Pending && (status == OrgStatus.Approved || status == OrgStatus.Rejected))
            || (from == OrgStatus.Approved && status == OrgStatus.Suspended)
            || (from == OrgStatus.Suspended && status == OrgStatus.Approved);
        if (!ok) revert InvalidStatus();
        org.status = status;
        emit OrganisationStatusChanged(account, status);
    }

    // -------------------------------------------------------------- campaigns

    function createCampaign(
        string calldata title, string calldata location, string calldata description,
        uint8 categories, uint128 goal, uint128 maxPerBeneficiary, uint64 deadline
    ) external whenNotPaused onlyApproved(OrgKind.NGO) returns (uint256 id) {
        if (
            bytes(title).length == 0 || goal == 0 || maxPerBeneficiary == 0 || maxPerBeneficiary > goal
                || categories == 0 || categories > ALL_CATEGORIES || deadline <= block.timestamp
        ) revert InvalidInput();

        id = _campaigns.length;
        Campaign storage c = _campaigns.push();
        c.id = id;
        c.ngo = msg.sender;
        c.categories = categories;
        c.createdAt = uint64(block.timestamp);
        c.deadline = deadline;
        c.goal = goal;
        c.maxPerBeneficiary = maxPerBeneficiary;
        c.title = title;
        c.location = location;
        c.description = description;
        emit CampaignCreated(id, msg.sender, title, goal);
    }

    function reviewCampaign(uint256 id, bool approve) external onlyRole(DEFAULT_ADMIN_ROLE) campaignExists(id) {
        Campaign storage c = _campaigns[id];
        if (c.status != CampaignStatus.Pending) revert InvalidStatus();
        c.status = approve ? CampaignStatus.Active : CampaignStatus.Rejected;
        emit CampaignStatusChanged(id, c.status);
    }

    /// @notice End a campaign. The owning NGO completes it; an administrator cancels it.
    /// @dev Issued vouchers stay redeemable until they expire. Everything else becomes refundable.
    function closeCampaign(uint256 id) external campaignExists(id) {
        Campaign storage c = _campaigns[id];
        if (c.status != CampaignStatus.Active) revert CampaignNotActive();
        if (msg.sender == c.ngo) {
            c.status = CampaignStatus.Completed;
        } else {
            _checkRole(DEFAULT_ADMIN_ROLE);
            c.status = CampaignStatus.Cancelled;
        }
        emit CampaignStatusChanged(id, c.status);
    }

    /// @notice Publish progress from the field. `evidenceHash` is the SHA-256 of a photo or
    ///         receipt kept off-chain, so anyone given the file can prove it was not altered.
    function postReport(uint256 id, string calldata message, bytes32 evidenceHash)
        external whenNotPaused campaignExists(id) onlyApproved(OrgKind.NGO)
    {
        if (_campaigns[id].ngo != msg.sender) revert NotCampaignOwner();
        if (bytes(message).length == 0) revert InvalidInput();
        emit FieldReport(id, msg.sender, message, evidenceHash);
    }

    // -------------------------------------------------------------- donations

    function donate(uint256 id, uint128 amount) external whenNotPaused nonReentrant campaignExists(id) {
        Campaign storage c = _campaigns[id];
        if (c.status != CampaignStatus.Active) revert CampaignNotActive();
        if (block.timestamp > c.deadline) revert CampaignEnded();
        if (amount == 0) revert InvalidInput();

        if (donated[id][msg.sender] == 0) c.donorCount++;
        donated[id][msg.sender] += amount;
        c.raised += amount;
        emit Donated(id, msg.sender, amount);
        token.safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice A donor's share of the money a closed campaign did not use.
    /// @dev Computed cumulatively: a donor who claims early can claim again after more vouchers expire.
    function refundable(uint256 id, address donor) public view campaignExists(id) returns (uint256) {
        Campaign storage c = _campaigns[id];
        if (c.status != CampaignStatus.Completed && c.status != CampaignStatus.Cancelled) return 0;
        if (c.raised == 0) return 0;
        uint256 unused = uint256(c.raised) - c.spent - c.reserved;
        return donated[id][donor] * unused / c.raised - refundedTo[id][donor];
    }

    /// @dev Works while paused, so donors can always recover unused money.
    function claimRefund(uint256 id) external nonReentrant {
        uint256 amount = refundable(id, msg.sender);
        if (amount == 0) revert NothingToRefund();
        refundedTo[id][msg.sender] += amount;
        _campaigns[id].refunded += uint128(amount);
        emit Refunded(id, msg.sender, amount);
        token.safeTransfer(msg.sender, amount);
    }

    // ---------------------------------------------------------- beneficiaries

    function registerBeneficiary(address account, bytes32 idHash)
        external whenNotPaused onlyApproved(OrgKind.NGO)
    {
        if (account == address(0) || idHash == bytes32(0)) revert InvalidInput();
        if (_beneficiaries[account].account != address(0)) revert AlreadyRegistered();
        OrgStatus s = _orgs[account].status;
        if (s != OrgStatus.None && s != OrgStatus.Rejected) revert AlreadyRegistered();
        if (beneficiaryByIdHash[idHash] != address(0)) revert DuplicateIdentity();

        beneficiaryByIdHash[idHash] = account;
        _beneficiaryList.push(account);
        _beneficiaries[account] = Beneficiary({
            account: account,
            registeredBy: msg.sender,
            active: true,
            registeredAt: uint64(block.timestamp),
            idHash: idHash
        });
        emit BeneficiaryRegistered(account, msg.sender, idHash);
    }

    /// @notice Suspend or reinstate a beneficiary, for example while investigating fraud.
    function setBeneficiaryActive(address account, bool active) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Beneficiary storage b = _beneficiaries[account];
        if (b.account == address(0)) revert UnknownId();
        if (b.active == active) revert InvalidStatus();
        b.active = active;
        emit BeneficiaryStatusChanged(account, active);
    }

    // --------------------------------------------------------------- vouchers

    /// @notice Issue an equal voucher to each beneficiary, reserving the money from the campaign.
    function issueVouchers(
        uint256 id, address[] calldata beneficiaries, uint128 amount, uint8 category, uint64 expiresAt
    ) external whenNotPaused campaignExists(id) onlyApproved(OrgKind.NGO) {
        Campaign storage c = _campaigns[id];
        uint256 n = beneficiaries.length;
        if (c.ngo != msg.sender) revert NotCampaignOwner();
        if (c.status != CampaignStatus.Active) revert CampaignNotActive();
        if (n == 0 || n > MAX_BATCH || amount == 0) revert InvalidInput();
        if (expiresAt <= block.timestamp || expiresAt > block.timestamp + MAX_VOUCHER_LIFETIME) revert InvalidInput();
        if (category >= CATEGORY_COUNT || (c.categories & (1 << category)) == 0) revert CategoryNotAllowed();
        if (uint256(amount) * n > available(id)) revert InsufficientFunds();

        // Safe: the line above proves amount * n fits inside `raised`, which is a uint128.
        c.reserved += uint128(uint256(amount) * n);

        for (uint256 i; i < n; ++i) {
            address who = beneficiaries[i];
            if (!_beneficiaries[who].active) revert BeneficiaryInactive();
            uint256 total = allocated[id][who] + amount;
            if (total > c.maxPerBeneficiary) revert BeneficiaryLimitExceeded();
            allocated[id][who] = total;
            if (!_served[id][who]) {
                _served[id][who] = true;
                c.beneficiaryCount++;
            }

            uint256 voucherId = _vouchers.length;
            _vouchers.push(Voucher({
                id: voucherId,
                campaignId: id,
                beneficiary: who,
                category: category,
                status: VoucherStatus.Active,
                issuedAt: uint64(block.timestamp),
                expiresAt: expiresAt,
                amount: amount,
                redeemed: 0
            }));
            _vouchersOf[who].push(voucherId);
            emit VoucherIssued(id, who, voucherId, amount, category, expiresAt);
        }
    }

    /// @notice Called by the vendor with a payment code the beneficiary signed off-chain.
    /// @dev The signature names this vendor and an exact amount, so an intercepted code is useless
    ///      to anyone else. Beneficiaries never need gas.
    function redeemVoucher(
        uint256 voucherId, uint128 amount, uint256 nonce, uint256 codeDeadline, bytes calldata signature
    ) external whenNotPaused nonReentrant onlyApproved(OrgKind.Vendor) {
        if (voucherId >= _vouchers.length) revert UnknownId();
        Voucher storage v = _vouchers[voucherId];
        address who = v.beneficiary;

        if (v.status != VoucherStatus.Active) revert VoucherNotActive();
        if (block.timestamp > v.expiresAt) revert VoucherExpired();
        if (block.timestamp > codeDeadline) revert CodeExpired();
        if (!_beneficiaries[who].active) revert BeneficiaryInactive();
        if ((_orgs[msg.sender].categories & (1 << v.category)) == 0) revert CategoryNotAllowed();
        if (amount == 0) revert InvalidInput();
        if (amount > v.amount - v.redeemed) revert AmountExceedsVoucher();
        if (nonceUsed[who][nonce]) revert CodeAlreadyUsed();

        bytes32 digest = _hashTypedDataV4(
            keccak256(abi.encode(REDEMPTION_TYPEHASH, voucherId, msg.sender, amount, nonce, codeDeadline))
        );
        if (!SignatureChecker.isValidSignatureNow(who, digest, signature)) revert InvalidSignature();

        nonceUsed[who][nonce] = true;
        v.redeemed += amount;
        if (v.redeemed == v.amount) v.status = VoucherStatus.Redeemed;
        Campaign storage c = _campaigns[v.campaignId];
        c.reserved -= amount;
        c.spent += amount;
        emit VoucherRedeemed(v.campaignId, msg.sender, voucherId, who, amount, v.category);
        token.safeTransfer(msg.sender, amount);
    }

    /// @notice Return the unspent part of an expired voucher to its campaign. Anyone may call this.
    function reclaimExpired(uint256 voucherId) external {
        if (voucherId >= _vouchers.length) revert UnknownId();
        if (block.timestamp <= _vouchers[voucherId].expiresAt) revert VoucherNotExpired();
        _release(voucherId, VoucherStatus.Expired);
    }

    /// @notice Withdraw a voucher early, for example when a beneficiary loses their wallet.
    function revokeVoucher(uint256 voucherId) external {
        if (voucherId >= _vouchers.length) revert UnknownId();
        if (_campaigns[_vouchers[voucherId].campaignId].ngo == msg.sender) {
            _requireApproved(msg.sender, OrgKind.NGO);
        } else {
            _checkRole(DEFAULT_ADMIN_ROLE);
        }
        _release(voucherId, VoucherStatus.Revoked);
    }

    function _release(uint256 voucherId, VoucherStatus status) private {
        Voucher storage v = _vouchers[voucherId];
        if (v.status != VoucherStatus.Active) revert VoucherNotActive();
        uint128 remaining = v.amount - v.redeemed;
        v.status = status;
        _campaigns[v.campaignId].reserved -= remaining;
        allocated[v.campaignId][v.beneficiary] -= remaining;
        emit VoucherReleased(v.campaignId, voucherId, remaining, status);
    }

    // -------------------------------------------------------------- emergency

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) { _pause(); }
    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) { _unpause(); }

    // ------------------------------------------------------------------ views

    /// @notice Money in a campaign that is not yet locked in vouchers, spent or refunded.
    function available(uint256 id) public view campaignExists(id) returns (uint256) {
        Campaign storage c = _campaigns[id];
        return uint256(c.raised) - c.reserved - c.spent - c.refunded;
    }

    function organisation(address account) external view returns (Organisation memory) { return _orgs[account]; }
    function beneficiary(address account) external view returns (Beneficiary memory) { return _beneficiaries[account]; }
    function vouchersOf(address account) external view returns (uint256[] memory) { return _vouchersOf[account]; }

    function counts() external view returns (uint256 orgs, uint256 campaigns, uint256 beneficiaries, uint256 vouchers) {
        return (_orgList.length, _campaigns.length, _beneficiaryList.length, _vouchers.length);
    }

    function getCampaign(uint256 id) external view campaignExists(id) returns (Campaign memory) {
        return _campaigns[id];
    }

    // Paged readers: each returns the items in [from, from + count), clipped to the end of the list.

    function getCampaigns(uint256 from, uint256 count) external view returns (Campaign[] memory out) {
        out = new Campaign[](_pageSize(from, count, _campaigns.length));
        for (uint256 i; i < out.length; ++i) out[i] = _campaigns[from + i];
    }

    function getOrganisations(uint256 from, uint256 count) external view returns (Organisation[] memory out) {
        out = new Organisation[](_pageSize(from, count, _orgList.length));
        for (uint256 i; i < out.length; ++i) out[i] = _orgs[_orgList[from + i]];
    }

    function getBeneficiaries(uint256 from, uint256 count) external view returns (Beneficiary[] memory out) {
        out = new Beneficiary[](_pageSize(from, count, _beneficiaryList.length));
        for (uint256 i; i < out.length; ++i) out[i] = _beneficiaries[_beneficiaryList[from + i]];
    }

    function getVouchers(uint256 from, uint256 count) external view returns (Voucher[] memory out) {
        out = new Voucher[](_pageSize(from, count, _vouchers.length));
        for (uint256 i; i < out.length; ++i) out[i] = _vouchers[from + i];
    }

    function _pageSize(uint256 from, uint256 count, uint256 length) private pure returns (uint256) {
        if (from >= length) return 0;
        return count < length - from ? count : length - from;
    }
}
