/** Domain types and constants. Enum order mirrors ReliefChain.sol. */

export const CATEGORIES = ["Food", "Water & hygiene", "Medical", "Shelter", "Education"] as const;

export enum OrgKind { None, NGO, Vendor }
export enum OrgStatus { None, Pending, Approved, Rejected, Suspended }
export enum CampaignStatus { Pending, Active, Rejected, Completed, Cancelled }
export enum VoucherStatus { Active, Redeemed, Expired, Revoked }

export interface Organisation {
  account: string;
  kind: OrgKind;
  status: OrgStatus;
  categories: number;
  appliedAt: number;
  name: string;
  location: string;
  details: string;
}

export interface Campaign {
  id: number;
  ngo: string;
  status: CampaignStatus;
  categories: number;
  createdAt: number;
  deadline: number;
  goal: bigint;
  maxPerBeneficiary: bigint;
  raised: bigint;
  reserved: bigint;
  spent: bigint;
  refunded: bigint;
  donorCount: number;
  beneficiaryCount: number;
  title: string;
  location: string;
  description: string;
}

export interface Beneficiary {
  account: string;
  registeredBy: string;
  active: boolean;
  registeredAt: number;
  idHash: string;
}

export interface Voucher {
  id: number;
  campaignId: number;
  beneficiary: string;
  category: number;
  status: VoucherStatus;
  issuedAt: number;
  expiresAt: number;
  amount: bigint;
  redeemed: bigint;
}

export interface LedgerEvent {
  key: string;
  name: string;
  args: Record<string, any>;
  campaignId: number | null;
  block: number;
  time: number;
  tx: string;
}

export interface Snapshot {
  organisations: Organisation[];
  campaigns: Campaign[];
  beneficiaries: Beneficiary[];
  vouchers: Voucher[];
  events: LedgerEvent[]; // newest first
  paused: boolean;
}

export const available = (c: Campaign) => c.raised - c.reserved - c.spent - c.refunded;
export const remaining = (v: Voucher) => v.amount - v.redeemed;
export const isClosed = (c: Campaign) => c.status === CampaignStatus.Completed || c.status === CampaignStatus.Cancelled;
export const isPublic = (c: Campaign) => c.status === CampaignStatus.Active || isClosed(c);
export const hasCategory = (mask: number, category: number) => (mask & (1 << category)) !== 0;
export const categoryList = (mask: number) => CATEGORIES.map((_, i) => i).filter((i) => hasCategory(mask, i));
export const nowSeconds = () => Math.floor(Date.now() / 1000);
export const isExpired = (v: Voucher) => v.status === VoucherStatus.Active && v.expiresAt < nowSeconds();
export const isUsable = (v: Voucher) => v.status === VoucherStatus.Active && !isExpired(v);
export const same = (a?: string | null, b?: string | null) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);
