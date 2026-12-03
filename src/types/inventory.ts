export type MovementType = "incoming" | "outgoing" | "adjustment";

export type Category = {
  id: string;
  workspaceId?: string;
  name: string;
  description: string;
};

export type Product = {
  id: string;
  workspaceId?: string;
  name: string;
  sku: string;
  categoryId: string;
  description: string;
  unitCost: number;
  sellingPrice: number;
  quantity: number;
  reorderLevel: number;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StockMovement = {
  id: string;
  workspaceId?: string;
  productId: string;
  type: MovementType;
  quantity: number;
  previousStock: number;
  updatedStock: number;
  date: string;
  notes: string;
};

export type Settings = {
  businessName: string;
  businessInfo: string;
  currency: string;
  userName: string;
  userEmail: string;
  lowStockAlerts: boolean;
  weeklyDigest: boolean;
};

export type StoreData = {
  categories: Category[];
  products: Product[];
  movements: StockMovement[];
  settings: Settings;
};
