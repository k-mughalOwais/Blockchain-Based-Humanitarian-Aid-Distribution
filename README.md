# ReliefChain

Blockchain-based humanitarian aid distribution. Donations are held by a smart contract and can only leave it in two ways: to a verified shop when a registered household uses a voucher there, or back to the donors when a campaign closes with money unused. No NGO or administrator can withdraw funds.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer. On Windows: `winget install OpenJS.NodeJS.LTS`, then open a new terminal.

```
npm install
npm run dev
```

Open http://localhost:5173. This starts a local blockchain, deploys the contracts, adds a month of fictional demo activity and starts the web app. Press Ctrl+C to stop. Each start begins again from the same demo data.

No wallet extension is needed: choose **Sign in** and pick a demo account.

## Demo video

`ReliefChain-Demo.mp4` in this folder is a captioned walkthrough recorded from the running site (`npm run dev`), covering every role: donor, NGO, administrator, household, shop, aid card sign-in, refunds, evidence checks and the public ledger.

## Five-minute demo

1. **Donor 1**: open a campaign and donate PKR 25,000.
2. **Programme office**: approve the waiting campaign and applications under Review.
3. **Indus Relief Network**: under Issue vouchers, give Household A a PKR 10,000 food voucher.
4. **Household A**: choose Pay a shop, pick Al-Barkat General Store, enter an amount and copy the code.
5. **Al-Barkat General Store** (in a second tab): paste the code and accept. The household's tab shows the payment as it happens.
6. Open **Public ledger** to see every step on record.
7. **Donor 1**: open "School kits after the floods", a closed campaign, and claim the unused share.

## Who does what

| Role | Can | Cannot |
|---|---|---|
| Administrator | Verify NGOs and shops, approve or cancel campaigns, suspend accounts, pause the programme | Move or withdraw donations |
| NGO | Propose campaigns, register households, issue and withdraw vouchers, post field reports | Receive donated money |
| Shop (vendor) | Accept payment codes for the types of aid it was approved for | Charge a voucher without the household's signature |
| Household (beneficiary) | Spend vouchers at a shop of their choice, without fees | Exceed the campaign's household limit |
| Donor | Donate, follow the money, claim unused money back | |

## How it works

```
Donor --donate--> ReliefChain contract --issueVouchers--> reserved for a household
                        |                                      |
                        |<---- expired or withdrawn -----------|
                        |                                      | household signs a code (off-chain, free)
                        |                                      v
Donor <--claimRefund-- (closed campaign)          Shop --redeemVoucher--> is paid
```

For every campaign the contract keeps `raised = spent + reserved + refunded + available`. A test runs 250 random operations and checks this after each one.

- **Payment codes** are EIP-712 signatures naming one voucher, one shop, one exact amount, a one-time number and an expiry of 15 minutes. A copied code is useless to anyone else.
- **Duplicate registration** is blocked by a fingerprint of the identity number, keyed with a secret shared between NGOs. The number itself never goes on-chain.
- **Evidence**: a report can include the SHA-256 fingerprint of a photo or receipt, which anyone holding the file can check.
- **Currency**: aPKR, a test rupee token with 6 decimals and a free faucet. Every amount is shown in PKR.

## Project layout

| Path | Contents |
|---|---|
| `contracts/contracts/ReliefChain.sol` | All programme rules |
| `contracts/contracts/AidToken.sol` | Test stablecoin |
| `contracts/test/` | Contract tests |
| `contracts/scripts/` | Deployment and demo data |
| `web/src/chain/` | Reading the chain, payment codes, demo accounts |
| `web/src/pages/` | One file per page or role |
| `scripts/dev.mjs` | The `npm run dev` launcher |

There is no separate server or database. The web app reads everything from the blockchain.

## Commands

| Command | Does |
|---|---|
| `npm run dev` | Runs everything locally |
| `npm run demo` | Runs the public demo version, with no separate blockchain |
| `npm test` | Runs the contract tests |
| `npm run build` | Builds the web app into `web/dist` |
| `npm run deploy:hoodi` | Deploys to the Hoodi test network |

## Put it online

The public site is a **demo**: it has all the demo accounts and a month of fictional activity, and needs no wallet, server or fees. The compiled contract runs inside each visitor's browser.

1. Push the project to a public GitHub repository, on the `main` branch.
2. On GitHub, open **Settings > Pages** and set **Source** to **GitHub Actions**.
3. Open the **Actions** tab, choose **Test and publish**, then **Run workflow**.

GitHub runs the tests and publishes to `https://<username>.github.io/<repository>/`. Every later push updates the site. To see the demo on your own computer first, run `npm run demo`.

What to know when presenting:

- Each visitor has a private copy, saved in their browser. Nobody else can change yours.
- Open the site in several tabs of the same browser to be a different person in each. Tabs follow each other within two seconds.
- Different devices do not share data, so paste payment codes between tabs rather than scanning from a phone.
- **Start again** at the top restores the original data. A demo older than 10 days restarts by itself, because its vouchers and campaigns have real expiry dates.

### Optional: a version on a public blockchain

This puts the contract on the Hoodi test network, where anyone can inspect it on [Etherscan](https://hoodi.etherscan.io). It starts empty, has no demo accounts, and everyone except households needs their own wallet with some free test ETH.

1. Make a new MetaMask wallet for this only. Never use one that holds real money.
2. Get free test ETH for it from a Hoodi faucet, such as https://hoodi-faucet.pk910.de.
3. Copy `contracts/.env.example` to `contracts/.env` and paste the wallet's private key after `DEPLOYER_PRIVATE_KEY=`. Git ignores this file.
4. Run `npm run deploy:hoodi`. The wallet becomes the administrator.
5. Commit and push `web/src/chain/generated`. This version appears at `.../<repository>/testnet/`.

## Limits to know about

- The contracts have not been audited. Do not use them with real money.
- The contract cannot tell whether goods were really handed over, or whether an NGO registered a real household. Verification, household limits, suspension and the public record reduce this risk but do not remove it.
- One wallet holds the administrator role. A real programme should give that role to a multi-signature wallet.
- Organisation details, campaigns, reports and wallet activity are public and permanent. Never put a person's name in them.
- An aid card key works like cash. If it is lost, the NGO withdraws the voucher and issues a new one to a new wallet. The same identity number cannot be registered again, so a replacement currently needs the administrator to agree a different reference with the NGO.
- To use a different token, set `TOKEN_ADDRESS` when deploying. It must have 6 decimals and charge no transfer fee.
