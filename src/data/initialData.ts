import type { StoreData } from "../types/inventory";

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
