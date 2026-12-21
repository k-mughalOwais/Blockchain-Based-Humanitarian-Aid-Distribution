/**
 * Demo accounts for the local Hardhat chain only. They come from Hardhat's published test
 * mnemonic, so their keys are public knowledge and must never hold real funds.
 * The order matches contracts/scripts/seed.ts.
 */
import { HDNodeWallet, Mnemonic } from "ethers";

const PHRASE = "test test test test test test test test test test test junk";

export const DEMO_REGISTRY_KEY = "demo-registry-key";

export type DemoRole = "Administrator" | "NGO" | "Vendor" | "Beneficiary" | "Donor" | "New applicant";

const people: [DemoRole, string][] = [
  ["Administrator", "Programme office"],
  ["NGO", "Indus Relief Network"],
  ["NGO", "Shifa Field Aid"],
  ["Vendor", "Al-Barkat General Store"],
  ["Vendor", "City Care Pharmacy"],
  ["Vendor", "Hamdard Supplies"],
  ["Beneficiary", "Household A, Sukkur"],
  ["Beneficiary", "Household B, Sukkur"],
  ["Beneficiary", "Household C, Sukkur"],
  ["Beneficiary", "Household D, Ziarat"],
  ["Beneficiary", "Household E, Ziarat"],
  ["Beneficiary", "Household F, Ziarat"],
  ["Donor", "Donor 1"],
  ["Donor", "Donor 2"],
  ["Donor", "Donor 3"],
  ["New applicant", "Roshan Rural Support"],
  ["New applicant", "Madina Kiryana"],
  ["New applicant", "Unregistered wallet"],
];

const mnemonic = Mnemonic.fromPhrase(PHRASE);
export const demoWallet = (index: number) => HDNodeWallet.fromMnemonic(mnemonic, `m/44'/60'/0'/0/${index}`);

let cache: { index: number; role: DemoRole; name: string; address: string }[] | null = null;
export const demoAccounts = () =>
  (cache ??= people.map(([role, name], index) => ({ index, role, name, address: demoWallet(index).address })));
