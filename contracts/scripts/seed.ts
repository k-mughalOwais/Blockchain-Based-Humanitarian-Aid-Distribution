/** Fills the local chain with about 30 days of demo activity. Every name and event here is fictional. */
const DAY = 86_400;
const pkr = (n: number) => BigInt(Math.round(n * 1e6));
const mask = (...cats: number[]) => cats.reduce((m, c) => m | (1 << c), 0);
const FOOD = 0, WATER = 1, MEDICAL = 2, SHELTER = 3, EDUCATION = 4;
const NGO = 1, VENDOR = 2, APPROVED = 2;

/** Must match DEMO_REGISTRY_KEY in web/src/chain/demo.ts. */
const REGISTRY_KEY = "demo-registry-key";

export async function seed(ethers: any, relief: any, token: any) {
  // Account order must match DEMO_ACCOUNTS in web/src/chain/demo.ts.
  const s = await ethers.getSigners();
  const [, ngoA, ngoB, vFood, vHealth, vBuild] = s;
  const people = s.slice(6, 12);
  const donors = s.slice(12, 15);
  const [pendingNgo, pendingVendor] = s.slice(15, 17);
  const address = await relief.getAddress();
  const now = Math.floor(Date.now() / 1000);

  /** Moves the chain clock to `daysAgo` days before now. Never moves backwards. */
  const at = async (daysAgo: number) => {
    const latest = (await ethers.provider.getBlock("latest")).timestamp;
    const target = Math.round(now - daysAgo * DAY);
    if (target > latest) {
      await ethers.provider.send("evm_setNextBlockTimestamp", [target]);
      await ethers.provider.send("evm_mine", []);
    }
  };

  const orgs = [
    [ngoA, NGO, "Indus Relief Network", "Sukkur, Sindh", "Flood response and food security across upper Sindh.", 0],
    [ngoB, NGO, "Shifa Field Aid", "Quetta, Balochistan", "Mobile clinics and winter shelter for remote districts.", 0],
    [vFood, VENDOR, "Al-Barkat General Store", "Sukkur, Sindh", "Flour, rice, oil, drinking water and hygiene kits.", mask(FOOD, WATER)],
    [vHealth, VENDOR, "City Care Pharmacy", "Quetta, Balochistan", "Prescription medicine and first aid.", mask(MEDICAL, WATER)],
    [vBuild, VENDOR, "Hamdard Supplies", "Quetta, Balochistan", "Tents, blankets, tarpaulin and school kits.", mask(SHELTER, EDUCATION)],
  ] as const;
  await at(30);
  for (const [who, kind, name, location, details, cats] of orgs) {
    await relief.connect(who).applyAsOrganisation(kind, name, location, details, cats);
    await relief.setOrganisationStatus(who.address, APPROVED);
  }

  await at(29);
  const end = now + 45 * DAY;
  await relief.connect(ngoA).createCampaign(
    "Food parcels for flood-hit families", "Sukkur, Sindh",
    "Monthly food and clean water vouchers for families who lost their homes and harvest to flooding along the Indus. Each family chooses what it needs from a verified local shop, so the money also supports the local market.",
    mask(FOOD, WATER), pkr(6_000_000), pkr(100_000), end);
  await relief.connect(ngoB).createCampaign(
    "Winter shelter in Ziarat", "Ziarat, Balochistan",
    "Tents, blankets and heating supplies for households facing sub-zero nights in the hills around Ziarat.",
    mask(SHELTER), pkr(3_750_000), pkr(125_000), end - 20 * DAY);
  await relief.connect(ngoB).createCampaign(
    "Mobile clinic medicine fund", "Quetta, Balochistan",
    "Covers prescriptions written by our mobile clinics, so patients can collect medicine from a nearby pharmacy at no cost.",
    mask(MEDICAL, WATER), pkr(2_250_000), pkr(62_500), end - 10 * DAY);
  await relief.connect(ngoA).createCampaign(
    "School kits after the floods", "Larkana, Sindh",
    "Uniforms, books and bags for children returning to reopened schools.",
    mask(EDUCATION), pkr(1_000_000), pkr(20_000), end);
  for (const id of [0, 1, 2, 3]) await relief.reviewCampaign(id, true);

  for (const d of donors) {
    for (let i = 0; i < 4; i++) await token.connect(d).faucet(pkr(2_500_000));
    await token.connect(d).approve(address, pkr(10_000_000));
  }
  for (let i = 0; i < people.length; i++) {
    const idHash = ethers.id(`${REGISTRY_KEY}:4550${i}1234567${i}`);
    await relief.connect(i < 3 ? ngoA : ngoB).registerBeneficiary(people[i].address, idHash);
  }

  const give = (d: number, id: number, amount: number) => relief.connect(donors[d]).donate(id, pkr(amount));
  const issue = (ngo: any, id: number, who: number[], amount: number, cat: number, days: number) =>
    relief.connect(ngo).issueVouchers(id, who.map((i) => people[i].address), pkr(amount), cat, now + days * DAY);

  const { chainId } = await ethers.provider.getNetwork();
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
  let nonce = 1;
  const redeem = async (person: number, voucherId: number, vendor: any, amount: number) => {
    const m = { voucherId, vendor: vendor.address, amount: pkr(amount), nonce: nonce++, deadline: now + 60 * DAY };
    const signature = await people[person].signTypedData(domain, types, m);
    await relief.connect(vendor).redeemVoucher(m.voucherId, m.amount, m.nonce, m.deadline, signature);
  };
  const report = (ngo: any, id: number, text: string) =>
    relief.connect(ngo).postReport(id, text, ethers.sha256(ethers.toUtf8Bytes(text)));

  await at(27); await give(0, 0, 875_000); await give(1, 1, 500_000);
  await at(25); await give(2, 0, 312_500); await give(1, 2, 450_000);
  await at(23); await issue(ngoA, 0, [0, 1, 2], 45_000, FOOD, 20); // vouchers 0-2
  await at(22); await redeem(0, 0, vFood, 16_130); await redeem(1, 1, vFood, 23_000);
  await at(20); await give(0, 1, 1_050_000); await issue(ngoB, 1, [3, 4, 5], 80_000, SHELTER, 25); // vouchers 3-5
  await report(ngoA, 0, "First 3 households registered in Sukkur and given food vouchers.");
  await at(18); await redeem(3, 3, vBuild, 80_000); await redeem(4, 4, vBuild, 52_500); await give(1, 0, 700_000);
  await at(15); await issue(ngoB, 2, [3, 5], 30_000, MEDICAL, 15); await redeem(2, 2, vFood, 37_060); // vouchers 6-7
  await at(13); await redeem(3, 6, vHealth, 9_600); await give(2, 2, 650_000); await give(0, 3, 225_000);
  await at(11); await redeem(0, 0, vFood, 17_750); await issue(ngoA, 0, [0, 1, 2], 15_000, WATER, 12); // vouchers 8-10
  await at(9); await give(0, 0, 1_025_000); await redeem(1, 9, vFood, 11_250); await redeem(5, 5, vBuild, 68_750);
  await report(ngoB, 1, "Tents and blankets collected by 3 households before the first snowfall.");
  await at(7); await issue(ngoA, 3, [0, 2], 18_750, EDUCATION, 14); await redeem(5, 7, vHealth, 21_230); // vouchers 11-12
  await at(5); await redeem(0, 11, vBuild, 18_750); await redeem(2, 12, vBuild, 15_500); await give(2, 1, 750_000);
  await at(4); await relief.connect(ngoA).closeCampaign(3); // closed, so donors can claim unused money
  await at(3); await redeem(1, 1, vFood, 13_750); await give(1, 2, 275_000);
  await at(2);
  await relief.connect(ngoA).createCampaign(
    "Clean water points in Jacobabad", "Jacobabad, Sindh",
    "Water and hygiene vouchers while damaged hand pumps are repaired.",
    mask(WATER), pkr(1_625_000), pkr(30_000), end);
  await relief.connect(pendingNgo).applyAsOrganisation(NGO, "Roshan Rural Support", "Tharparkar, Sindh", "Drought relief and livestock support.", 0);
  await at(1);
  await relief.connect(pendingVendor).applyAsOrganisation(VENDOR, "Madina Kiryana", "Jacobabad, Sindh", "Groceries and bottled water.", mask(FOOD, WATER));
  await give(0, 0, 400_000); await redeem(2, 10, vFood, 5_690);
  await at(0);
  console.log("  Demo data    5 campaigns, 7 organisations, 6 beneficiaries, 13 vouchers");
}
