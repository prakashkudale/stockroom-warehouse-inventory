export type Role = 'ADMIN' | 'MANAGER' | 'STAFF';

export const roleLabels: Record<Role, string> = {
  ADMIN: 'Admin', MANAGER: 'Manager', STAFF: 'Staff',
};

export interface Organization {
  id: string;
  name: string;
  role: Role;
}

export interface Session {
  user: { id: string; name: string; email: string };
  organizations: Organization[];
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  city: string;
  revision: number;
  skuCount?: number;
  archivedAt?: number;
}

export interface Product {
  id: string;
  name: string;
  code: string;
  category: string;
  categoryId: string;
  priceCents: number;
  supplier: string;
  supplierId: string;
  unit: string | null;
  unitId: string | null;
  revision: number;
}
export interface ProductPage {items:Product[];total:number;page:number;pageSize:number}

export interface Category {
  id: string;
  name: string;
  active: boolean;
  revision: number;
  productCount: number;
}

export interface MasterChoice extends Category {
  details: string;
  canDelete?: boolean;
}

export interface WarehouseStock {
  productId: string;
  name: string;
  code: string;
  categoryId?:string|null;
  category?:string|null;
  unit: string | null;
  quantityMilli: number | null;
  reservedMilli: number | null;
  availableMilli: number | null;
  minimumMilli: number | null;
  revision: number | null;
  assignmentRevision: number;
  archivedAt: number | null;
}
export interface OpeningHistory {
  id: string;
  productName: string;
  productCode: string;
  unit: string;
  quantityMilli: number;
  actorName: string;
  createdAt: number;
  kind: 'OPENING' | 'RECEIVE' | 'OUT' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'CORRECTION' | 'PURCHASE_RECEIPT';
  transferId: string | null;
  beforeMilli: number;
  afterMilli: number;
  reason: string;
  reference: string;
}
export interface StockDetails {
  items: WarehouseStock[];
  candidates: {id:string;name:string;code:string;unit:string|null;revision:number}[];
  history: OpeningHistory[];
  historyTotal:number;
  historyPage:number;
  historyPageSize:number;
  removedItems: WarehouseStock[];
  total:number;
  page:number;
  pageSize:number;
}

export interface PurchaseLine {
  productId:string;
  productName:string;
  productCode:string;
  unit:string;
  unitId:string;
  quantityMilli:number;
  priceCents:number;
  totalCents:number;
}
export interface PurchaseOrder {
  id:string;
  orderNumber:string;
  warehouseId:string;
  warehouseName:string;
  supplierId:string;
  supplierName:string;
  status:'DRAFT'|'CONFIRMED'|'RECEIVED'|'CANCELLED';
  reference:string;
  notes:string;
  totalCents:number;
  revision:number;
  createdAt:number;
  receivedAt:number|null;
  receivedBy:string|null;
  lines:PurchaseLine[];
}

export interface ReceiptPreviewLine extends PurchaseLine {
  revision:number;
  beforeMilli:number;
  afterMilli:number;
}

export interface SalesLine {productId:string;productName:string;productCode:string;unit:string;unitId:string;quantityMilli:number}
export interface SalesOrder {
  id:string;orderNumber:string;warehouseId:string;warehouseName:string;customerId:string;customerName:string;
  status:'DRAFT'|'CONFIRMED'|'SHIPPED'|'CANCELLED';reference:string;notes:string;revision:number;createdAt:number;
  shippedAt:number|null;shippedBy:string|null;lines:SalesLine[];
}

export interface TeamMember {
  id: string;
  name: string;
  email: string;
  role: Role;
  warehouseIds: string[];
}

export interface Invitation {
  id: string;
  email: string;
  name: string | null;
  role: Role;
  warehouseIds: string[];
  expiresAt: number;
}

export interface Team {
  members: TeamMember[];
  invitations: Invitation[];
}

export interface InvitationPreview {
  email: string;
  name: string | null;
  organization: string;
  role: Role;
  warehouses: { id: string; name: string }[];
  accountExists: boolean;
}
