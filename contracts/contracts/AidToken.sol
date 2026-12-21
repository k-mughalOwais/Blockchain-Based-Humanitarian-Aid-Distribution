// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title AidToken (aPKR)
/// @notice Test stablecoin used to denominate aid in Pakistani rupees instead of volatile ETH.
/// @dev Anyone can mint from the faucet, so this must never be used where value is real.
///      A production deployment passes the address of a real rupee-backed token to ReliefChain.
contract AidToken is ERC20 {
    uint256 public constant FAUCET_LIMIT = 2_500_000e6;

    error FaucetLimit();

    constructor() ERC20("Aid Rupee (test)", "aPKR") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function faucet(uint256 amount) external {
        if (amount > FAUCET_LIMIT) revert FaucetLimit();
        _mint(msg.sender, amount);
    }
}
