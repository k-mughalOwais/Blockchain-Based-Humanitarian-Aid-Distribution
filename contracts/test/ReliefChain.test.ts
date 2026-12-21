import { expect } from "chai";
import { network } from "hardhat";

const { ethers, networkHelpers } = await network.create();
const { loadFixture, time } = networkHelpers;

const pkr = (n: number) => BigInt(Math.round(n * 1e6));
const DAY = 86_400;
const NGO = 1, VENDOR = 2;
const APPROVED = 2, REJECTED = 3, SUSPENDED = 4;
const FOOD = 0, WATER = 1, MEDICAL = 2;
const mask = (...cats: number[]) => cats.reduce((m, c) => m | (1 << c), 0);
const id = (s: string) => ethers.id(s);

async function base() {
  const [admin, ngo, ngo2, vendor, vendor2, alice, bob, donor, donor2, outsider] = await ethers.getSigners();
  const token = await ethers.deployContract("AidToken");
  const relief = await ethers.deployContract("ReliefChain", [await token.getAddress(), admin.address]);
  const address = await relief.getAddress();

  const orgs = [[ngo, NGO, 0], [ngo2, NGO, 0], [vendor, VENDOR, mask(FOOD, WATER)], [vendor2, VENDOR, mask(FOOD)]] as const;
  for (const [s, kind, cats] of orgs) {
    await relief.connect(s).applyAsOrganisation(kind, "Org", "Sindh", "", cats);
    await relief.setOrganisationStatus(s.address, APPROVED);
  }
  for (const s of [donor, donor2]) {
    await token.connect(s).faucet(pkr(10_000));
    await token.connect(s).approve(address, ethers.MaxUint256);
  }
  const deadline = (await time.latest()) + 30 * DAY;
  await relief.connect(ngo).createCampaign("Flood relief", "Sindh", "Food parcels", mask(FOOD, WATER), pkr(5_000), pkr(200), deadline);
  await relief.reviewCampaign(0, true);
  await relief.connect(ngo).registerBeneficiary(alice.address, id("alice"));
  await relief.connect(ngo).registerBeneficiary(bob.address, id("bob"));

  const chainId = (await ethers.provider.getNetwork()).chainId;
  const domain = { name: "ReliefChain", version: "1", chainId, verifyingContract: address };
  const types = {
    Redemption: [
      { name: "voucherId", type: "uint256" },
      { name: "vendor", type: "address" },
      { name: "amount", type: "uint256" },
      { name: "nonce", type: "uint256" },
      { name: "deadline", type: "uint256" },
    ],
  };
  const sign = (who: any, voucherId: number, to: any, amount: bigint, nonce: number, codeDeadline: number): Promise<string> =>
    who.signTypedData(domain, types, { voucherId, vendor: to.address, amount, nonce, deadline: codeDeadline });
  const redeem = async (who: any, voucherId: number, to: any, amount: bigint, nonce: number) => {
    const d = (await time.latest()) + 600;
    return relief.connect(to).redeemVoucher(voucherId, amount, nonce, d, await sign(who, voucherId, to, amount, nonce, d));
  };
  return { admin, ngo, ngo2, vendor, vendor2, alice, bob, donor, donor2, outsider, token, relief, address, sign, redeem, deadline };
}

/** Campaign with PKR 1,000 raised and a PKR 100 food voucher (id 0) for Alice. */
async function funded() {
  const f = await base();
  await f.relief.connect(f.donor).donate(0, pkr(1_000));
  const expiry = (await time.latest()) + 10 * DAY;
  await f.relief.connect(f.ngo).issueVouchers(0, [f.alice.address], pkr(100), FOOD, expiry);
  return { ...f, expiry };
}

describe("ReliefChain", function () {
  describe("organisations", function () {
    it("moves an applicant from pending to approved, and lets a rejected one re-apply", async function () {
      const { relief, outsider } = await loadFixture(base);
      const apply = () => relief.connect(outsider).applyAsOrganisation(NGO, "New", "KPK", "", 0);
      await apply();
      await expect(apply()).to.be.revertedWithCustomError(relief, "AlreadyRegistered");
      await relief.setOrganisationStatus(outsider.address, REJECTED);
      await apply();
      await relief.setOrganisationStatus(outsider.address, APPROVED);
      expect((await relief.organisation(outsider.address)).status).to.equal(2n);
      expect((await relief.counts()).orgs).to.equal(5n); // re-applying does not add a duplicate entry
    });

    it("only lets an administrator change status, along valid transitions", async function () {
      const { relief, ngo, outsider } = await loadFixture(base);
      await expect(relief.connect(outsider).setOrganisationStatus(ngo.address, SUSPENDED))
        .to.be.revertedWithCustomError(relief, "AccessControlUnauthorizedAccount");
      await expect(relief.setOrganisationStatus(ngo.address, REJECTED)).to.be.revertedWithCustomError(relief, "InvalidStatus");
      await expect(relief.setOrganisationStatus(outsider.address, APPROVED)).to.be.revertedWithCustomError(relief, "InvalidStatus");
    });

    it("blocks a suspended NGO and requires vendors to declare categories", async function () {
      const { relief, ngo, alice, outsider } = await loadFixture(funded);
      await relief.setOrganisationStatus(ngo.address, SUSPENDED);
      await expect(relief.connect(ngo).issueVouchers(0, [alice.address], 1, FOOD, (await time.latest()) + DAY))
        .to.be.revertedWithCustomError(relief, "NotApproved");
      await expect(relief.connect(outsider).applyAsOrganisation(VENDOR, "Shop", "", "", 0))
        .to.be.revertedWithCustomError(relief, "InvalidInput");
    });
  });

  describe("campaigns and donations", function () {
    it("rejects donations until the campaign is approved, and after its deadline", async function () {
      const { relief, ngo, donor, deadline } = await loadFixture(base);
      await relief.connect(ngo).createCampaign("Second", "X", "", mask(FOOD), pkr(100), pkr(10), deadline);
      await expect(relief.connect(donor).donate(1, pkr(5))).to.be.revertedWithCustomError(relief, "CampaignNotActive");
      await time.increaseTo(deadline + 1);
      await expect(relief.connect(donor).donate(0, pkr(5))).to.be.revertedWithCustomError(relief, "CampaignEnded");
    });

    it("escrows donations and counts each donor once", async function () {
      const { relief, token, donor, donor2, address } = await loadFixture(base);
      await expect(relief.connect(donor).donate(0, pkr(50))).to.emit(relief, "Donated").withArgs(0, donor.address, pkr(50));
      await relief.connect(donor).donate(0, pkr(25));
      await relief.connect(donor2).donate(0, pkr(25));
      const c = await relief.getCampaign(0);
      expect(c.raised).to.equal(pkr(100));
      expect(c.donorCount).to.equal(2n);
      expect(await token.balanceOf(address)).to.equal(pkr(100));
    });

    it("rejects invalid campaigns, non-NGOs and unknown ids", async function () {
      const { relief, ngo, donor, deadline } = await loadFixture(base);
      await expect(relief.connect(donor).createCampaign("T", "", "", 1, 10, 1, deadline)).to.be.revertedWithCustomError(relief, "NotApproved");
      await expect(relief.connect(ngo).createCampaign("T", "", "", 32, 10, 1, deadline)).to.be.revertedWithCustomError(relief, "InvalidInput");
      await expect(relief.connect(ngo).createCampaign("T", "", "", 1, 10, 11, deadline)).to.be.revertedWithCustomError(relief, "InvalidInput");
      await expect(relief.connect(donor).donate(9, 1)).to.be.revertedWithCustomError(relief, "UnknownId");
    });

    it("lets only the owning NGO post field reports", async function () {
      const { relief, ngo, ngo2 } = await loadFixture(base);
      await expect(relief.connect(ngo).postReport(0, "Delivered", id("photo"))).to.emit(relief, "FieldReport");
      await expect(relief.connect(ngo2).postReport(0, "Fake", id("x"))).to.be.revertedWithCustomError(relief, "NotCampaignOwner");
    });
  });

  describe("beneficiaries", function () {
    it("refuses a second wallet for the same identity", async function () {
      const { relief, ngo2, outsider } = await loadFixture(base);
      await expect(relief.connect(ngo2).registerBeneficiary(outsider.address, id("alice")))
        .to.be.revertedWithCustomError(relief, "DuplicateIdentity");
    });

    it("keeps organisations and beneficiaries separate", async function () {
      const { relief, ngo, vendor, alice } = await loadFixture(base);
      await expect(relief.connect(ngo).registerBeneficiary(vendor.address, id("v"))).to.be.revertedWithCustomError(relief, "AlreadyRegistered");
      await expect(relief.connect(alice).applyAsOrganisation(VENDOR, "Shop", "", "", 1)).to.be.revertedWithCustomError(relief, "AlreadyRegistered");
    });
  });

  describe("vouchers", function () {
    it("reserves funds and refuses to over-allocate", async function () {
      const { relief, ngo, alice, bob, expiry } = await loadFixture(funded);
      expect(await relief.available(0)).to.equal(pkr(900));
      const issue = (who: string[], amt: bigint, cat = FOOD) => relief.connect(ngo).issueVouchers(0, who, amt, cat, expiry);
      await expect(issue([bob.address], pkr(901))).to.be.revertedWithCustomError(relief, "InsufficientFunds");
      await expect(issue([alice.address], pkr(101))).to.be.revertedWithCustomError(relief, "BeneficiaryLimitExceeded");
      await expect(issue([alice.address, alice.address], pkr(60))).to.be.revertedWithCustomError(relief, "BeneficiaryLimitExceeded");
      await expect(issue([bob.address], pkr(10), MEDICAL)).to.be.revertedWithCustomError(relief, "CategoryNotAllowed");
    });

    it("refuses unregistered beneficiaries and other NGOs", async function () {
      const { relief, ngo, ngo2, alice, outsider, expiry } = await loadFixture(funded);
      await expect(relief.connect(ngo).issueVouchers(0, [outsider.address], 1, FOOD, expiry)).to.be.revertedWithCustomError(relief, "BeneficiaryInactive");
      await expect(relief.connect(ngo2).issueVouchers(0, [alice.address], 1, FOOD, expiry)).to.be.revertedWithCustomError(relief, "NotCampaignOwner");
    });

    it("pays the vendor for partial and full redemption", async function () {
      const { relief, token, vendor, alice, redeem } = await loadFixture(funded);
      await redeem(alice, 0, vendor, pkr(40), 1);
      expect(await token.balanceOf(vendor.address)).to.equal(pkr(40));
      await redeem(alice, 0, vendor, pkr(60), 2);
      expect((await relief.getVouchers(0, 1))[0].status).to.equal(1n);
      const c = await relief.getCampaign(0);
      expect([c.spent, c.reserved]).to.deep.equal([pkr(100), 0n]);
      await expect(redeem(alice, 0, vendor, 1n, 3)).to.be.revertedWithCustomError(relief, "VoucherNotActive");
    });

    it("rejects replayed, altered, stolen, expired and forged codes", async function () {
      const { relief, vendor, vendor2, alice, bob, sign, redeem } = await loadFixture(funded);
      const d = (await time.latest()) + 600;
      const sig = await sign(alice, 0, vendor, pkr(10), 7, d);
      await expect(relief.connect(vendor).redeemVoucher(0, pkr(20), 7, d, sig)).to.be.revertedWithCustomError(relief, "InvalidSignature");
      await expect(relief.connect(vendor2).redeemVoucher(0, pkr(10), 7, d, sig)).to.be.revertedWithCustomError(relief, "InvalidSignature");
      await expect(redeem(bob, 0, vendor, pkr(10), 8)).to.be.revertedWithCustomError(relief, "InvalidSignature");
      await relief.connect(vendor).redeemVoucher(0, pkr(10), 7, d, sig);
      await expect(relief.connect(vendor).redeemVoucher(0, pkr(10), 7, d, sig)).to.be.revertedWithCustomError(relief, "CodeAlreadyUsed");
      const late = await sign(alice, 0, vendor, pkr(10), 9, d);
      await time.increaseTo(d + 1);
      await expect(relief.connect(vendor).redeemVoucher(0, pkr(10), 9, d, late)).to.be.revertedWithCustomError(relief, "CodeExpired");
    });

    it("enforces vendor categories, vendor approval, balance and beneficiary suspension", async function () {
      const { relief, ngo, vendor, vendor2, outsider, alice, bob, redeem, expiry } = await loadFixture(funded);
      await relief.connect(ngo).issueVouchers(0, [bob.address], pkr(20), WATER, expiry);
      await expect(redeem(bob, 1, vendor2, pkr(5), 1)).to.be.revertedWithCustomError(relief, "CategoryNotAllowed");
      await expect(redeem(alice, 0, outsider, pkr(5), 1)).to.be.revertedWithCustomError(relief, "NotApproved");
      await expect(redeem(alice, 0, vendor, pkr(101), 1)).to.be.revertedWithCustomError(relief, "AmountExceedsVoucher");
      await relief.setBeneficiaryActive(alice.address, false);
      await expect(redeem(alice, 0, vendor, pkr(5), 1)).to.be.revertedWithCustomError(relief, "BeneficiaryInactive");
    });

    it("returns expired and revoked balances to the campaign", async function () {
      const { relief, ngo, outsider, vendor, alice, bob, redeem, expiry } = await loadFixture(funded);
      await relief.connect(ngo).issueVouchers(0, [bob.address], pkr(50), FOOD, expiry);
      await expect(relief.connect(outsider).revokeVoucher(1)).to.be.revertedWithCustomError(relief, "AccessControlUnauthorizedAccount");
      await relief.connect(ngo).revokeVoucher(1);
      expect(await relief.allocated(0, bob.address)).to.equal(0n);
      await redeem(alice, 0, vendor, pkr(30), 1);
      await expect(relief.reclaimExpired(0)).to.be.revertedWithCustomError(relief, "VoucherNotExpired");
      await time.increaseTo(expiry + 1);
      await expect(redeem(alice, 0, vendor, pkr(5), 2)).to.be.revertedWithCustomError(relief, "VoucherExpired");
      await relief.connect(outsider).reclaimExpired(0);
      expect(await relief.available(0)).to.equal(pkr(970));
      await expect(relief.reclaimExpired(0)).to.be.revertedWithCustomError(relief, "VoucherNotActive");
    });
  });

  describe("closing and refunds", function () {
    it("refunds donors pro rata, including money released after they first claimed", async function () {
      const { relief, token, ngo, donor, donor2, outsider, vendor, alice, redeem, expiry } = await loadFixture(funded);
      await relief.connect(donor2).donate(0, pkr(3_000)); // donor 25%, donor2 75%
      await redeem(alice, 0, vendor, pkr(20), 1); // 80 still reserved
      await expect(relief.connect(donor).claimRefund(0)).to.be.revertedWithCustomError(relief, "NothingToRefund");
      await relief.connect(ngo).closeCampaign(0);
      expect(await relief.refundable(0, donor.address)).to.equal(pkr(975));
      await relief.connect(donor).claimRefund(0);
      await expect(relief.connect(donor).claimRefund(0)).to.be.revertedWithCustomError(relief, "NothingToRefund");
      await expect(relief.connect(outsider).claimRefund(0)).to.be.revertedWithCustomError(relief, "NothingToRefund");

      await redeem(alice, 0, vendor, pkr(40), 2); // still redeemable after closing
      await time.increaseTo(expiry + 1);
      await relief.reclaimExpired(0); // last 40 released
      expect(await relief.refundable(0, donor.address)).to.equal(pkr(10));
      await relief.connect(donor).claimRefund(0);
      await relief.connect(donor2).claimRefund(0);
      expect(await token.balanceOf(await relief.getAddress())).to.equal(0n);
    });

    it("only lets the owner or an administrator close, once", async function () {
      const { relief, ngo2, donor } = await loadFixture(funded);
      await expect(relief.connect(ngo2).closeCampaign(0)).to.be.revertedWithCustomError(relief, "AccessControlUnauthorizedAccount");
      await relief.closeCampaign(0);
      expect((await relief.getCampaign(0)).status).to.equal(4n);
      await expect(relief.closeCampaign(0)).to.be.revertedWithCustomError(relief, "CampaignNotActive");
      await expect(relief.connect(donor).donate(0, 1)).to.be.revertedWithCustomError(relief, "CampaignNotActive");
    });
  });

  it("stops money moving in while paused but still allows refunds", async function () {
    const { relief, donor, vendor, alice, redeem, outsider } = await loadFixture(funded);
    await expect(relief.connect(outsider).pause()).to.be.revertedWithCustomError(relief, "AccessControlUnauthorizedAccount");
    await relief.pause();
    await expect(relief.connect(donor).donate(0, 1)).to.be.revertedWithCustomError(relief, "EnforcedPause");
    await expect(redeem(alice, 0, vendor, pkr(1), 1)).to.be.revertedWithCustomError(relief, "EnforcedPause");
    await relief.closeCampaign(0);
    await relief.connect(donor).claimRefund(0);
    await relief.unpause();
  });

  it("clips paged reads", async function () {
    const { relief } = await loadFixture(funded);
    expect((await relief.getCampaigns(0, 100)).length).to.equal(1);
    expect((await relief.getCampaigns(5, 100)).length).to.equal(0);
    expect((await relief.getOrganisations(3, ethers.MaxUint256)).length).to.equal(1);
    expect((await relief.getBeneficiaries(1, 1)).length).to.equal(1);
  });

  it("stays solvent through a random sequence of operations", async function () {
    this.timeout(120_000);
    const { relief, token, ngo, vendor, alice, bob, donor, donor2, redeem, address } = await loadFixture(base);
    let seed = 42;
    const rnd = (n: number) => {
      seed = Number((BigInt(seed) * 1103515245n + 12345n) % 2147483648n);
      return Math.floor((seed / 2147483648) * n);
    };
    const seen: Record<string, number> = {};
    for (let i = 0; i < 250; i++) {
      const vouchers = await relief.getVouchers(0, 1000);
      const v = vouchers.length ? vouchers[rnd(vouchers.length)] : null;
      const op = i === 200 ? "close" : ["donate", "issue", "redeem", "redeem", "revoke", "reclaim", "refund"][rnd(7)];
      const aDonor = [donor, donor2][rnd(2)];
      try {
        if (op === "close") await relief.connect(ngo).closeCampaign(0);
        else if (op === "donate") await relief.connect(aDonor).donate(0, 1 + rnd(97_000_003));
        else if (op === "issue") {
          const expiry = (await time.latest()) + 60 + rnd(3000);
          await relief.connect(ngo).issueVouchers(0, [[alice, bob][rnd(2)].address], 1 + rnd(40_000_001), rnd(2), expiry);
        } else if (op === "refund") await relief.connect(aDonor).claimRefund(0);
        else if (!v) continue;
        else if (op === "redeem") await redeem(v.beneficiary === alice.address ? alice : bob, Number(v.id), vendor, 1n + BigInt(rnd(20_000_000)), i);
        else if (op === "revoke") await relief.connect(ngo).revokeVoucher(v.id);
        else {
          await time.increase(400);
          await relief.reclaimExpired(v.id);
        }
        seen[op] = (seen[op] ?? 0) + 1;
      } catch (e: any) {
        if (!/revert/.test(e.message)) throw e; // invalid operations are expected to revert
      }
      const c = await relief.getCampaign(0);
      const locked = (await relief.getVouchers(0, 1000))
        .filter((x) => x.status === 0n)
        .reduce((sum, x) => sum + x.amount - x.redeemed, 0n);
      expect(c.reserved).to.equal(locked);
      expect(await token.balanceOf(address)).to.equal(c.raised - c.spent - c.refunded);
      expect(await relief.available(0)).to.equal(c.raised - c.spent - c.refunded - c.reserved);
    }
    for (const op of ["donate", "issue", "redeem", "revoke", "reclaim", "refund", "close"]) {
      expect(seen[op] ?? 0, op).to.be.greaterThan(0);
    }
  });
});
