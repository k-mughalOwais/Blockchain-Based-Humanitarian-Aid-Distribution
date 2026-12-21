/** Payment codes: an EIP-712 signature a beneficiary makes off-chain and a vendor submits. */
import { getAddress, hexlify, keccak256, randomBytes, sha256, toUtf8Bytes, type Signer } from "ethers";
import { CHAIN_ID, RELIEF_ADDRESS } from "./client";

export const CODE_LIFETIME = 15 * 60; // seconds
const PREFIX = "RC1";

const domain = { name: "ReliefChain", version: "1", chainId: CHAIN_ID, verifyingContract: RELIEF_ADDRESS };
const types = {
  Redemption: [
    { name: "voucherId", type: "uint256" },
    { name: "vendor", type: "address" },
    { name: "amount", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint256" },
  ],
};

export interface PaymentCode {
  voucherId: number;
  vendor: string;
  amount: bigint;
  nonce: bigint;
  deadline: number;
  signature: string;
}

export async function createPaymentCode(signer: Signer, voucherId: number, vendor: string, amount: bigint): Promise<string> {
  const nonce = BigInt(hexlify(randomBytes(8)));
  const deadline = Math.floor(Date.now() / 1000) + CODE_LIFETIME;
  const signature = await signer.signTypedData(domain, types, { voucherId, vendor, amount, nonce, deadline });
  return [PREFIX, voucherId, vendor, amount, nonce, deadline, signature].join(".");
}

export function parsePaymentCode(text: string): PaymentCode {
  const parts = text.trim().split(".");
  const [prefix, voucherId, vendor, amount, nonce, deadline, signature] = parts;
  const numeric = [voucherId, amount, nonce, deadline].every((n) => /^\d+$/.test(n ?? ""));
  if (parts.length !== 7 || prefix !== PREFIX || !numeric || !/^0x([0-9a-f]{2})+$/i.test(signature)) {
    throw new Error("This is not a complete payment code. Scan or copy it again.");
  }
  return {
    voucherId: Number(voucherId),
    vendor: getAddress(vendor),
    amount: BigInt(amount),
    nonce: BigInt(nonce),
    deadline: Number(deadline),
    signature,
  };
}

/**
 * Hash that goes on-chain instead of an identity number. ID numbers are short enough to guess, so the
 * hash is keyed with a secret shared by participating NGOs. The same person always gives the same hash,
 * which is what lets the contract refuse duplicates.
 */
export const identityHash = (registryKey: string, idNumber: string) =>
  keccak256(toUtf8Bytes(`${registryKey}:${idNumber.replace(/[^0-9a-z]/gi, "").toUpperCase()}`));

export const fileHash = async (file: File) => sha256(new Uint8Array(await file.arrayBuffer()));
