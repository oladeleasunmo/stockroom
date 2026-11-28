export type MovementType = "incoming" | "outgoing" | "adjustment";

export type Category = {
  id: string;
  name: string;
  description: string;
};

export type Product = {
  id: string;
  name: string;
  sku: string;
  categoryId: string;
  description: string;
  unitCost: number;
  sellingPrice: number;
  quantity: number;
  reorderLevel: number;
  createdAt: string;
  updatedAt: string;
};

export type StockMovement = {
  id: string;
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

export const initialData: StoreData = {
  categories: [],
  products: [],
  movements: [],
  settings: {
    businessName: "My Workspace",
    businessInfo: "",
    currency: "GBP",
    userName: "Workspace Owner",
    userEmail: "",
    lowStockAlerts: true,
    weeklyDigest: true,
  },
};
