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

export const categories: Category[] = [
  {
    id: "cat-1",
    name: "Packaging",
    description: "Shipping cartons, mailers and protective packaging.",
  },
  { id: "cat-2", name: "Office", description: "Everyday workplace and desk supplies." },
  {
    id: "cat-3",
    name: "Safety",
    description: "Protective equipment and workplace safety products.",
  },
  { id: "cat-4", name: "Cleaning", description: "Commercial cleaning products and consumables." },
  {
    id: "cat-5",
    name: "Hardware",
    description: "Tools, fixings and general maintenance hardware.",
  },
  {
    id: "cat-6",
    name: "Warehouse",
    description: "Storage, labelling and material handling supplies.",
  },
];

const productRows: Array<[string, string, string, number, number, number, number]> = [
  ["Double Wall Shipping Box — Medium", "PKG-1042", "cat-1", 1.45, 3.2, 184, 40],
  ["Kraft Padded Mailer — Size 4", "PKG-1078", "cat-1", 0.62, 1.35, 28, 35],
  ["Clear Packing Tape 48mm", "PKG-1124", "cat-1", 1.18, 2.75, 0, 24],
  ["Biodegradable Void Fill 10L", "PKG-1189", "cat-1", 4.8, 8.5, 43, 15],
  ["A4 Recycled Copy Paper", "OFF-2031", "cat-2", 3.95, 6.95, 76, 20],
  ["Permanent Marker — Black", "OFF-2074", "cat-2", 0.74, 1.65, 112, 30],
  ["Heavy Duty Stapler", "OFF-2145", "cat-2", 9.4, 16.9, 9, 10],
  ["Thermal Label Roll 100×150", "OFF-2190", "cat-2", 5.25, 9.8, 31, 18],
  ["Nitrile Gloves — Large", "SAF-3012", "cat-3", 6.9, 11.95, 14, 20],
  ["Hi-Vis Safety Vest", "SAF-3058", "cat-3", 4.65, 9.5, 38, 12],
  ["Protective Safety Glasses", "SAF-3099", "cat-3", 2.2, 5.4, 0, 15],
  ["First Aid Refill Kit", "SAF-3167", "cat-3", 18.5, 31.5, 7, 8],
  ["Multi-Surface Cleaner 5L", "CLN-4014", "cat-4", 7.8, 13.25, 22, 10],
  ["Blue Centrefeed Roll — 6 Pack", "CLN-4052", "cat-4", 11.6, 18.9, 16, 12],
  ["Heavy Duty Refuse Sacks", "CLN-4108", "cat-4", 8.15, 14.5, 52, 18],
  ["Microfibre Cloths — 10 Pack", "CLN-4163", "cat-4", 4.1, 8.2, 11, 12],
  ["Claw Hammer 16oz", "HRD-5019", "cat-5", 8.75, 15.95, 18, 8],
  ["Utility Knife — Retractable", "HRD-5061", "cat-5", 3.2, 6.75, 27, 10],
  ["Assorted Screw Set — 500pc", "HRD-5117", "cat-5", 12.4, 21.5, 6, 8],
  ["Measuring Tape 5m", "HRD-5184", "cat-5", 3.95, 8.25, 34, 10],
  ["Stackable Picking Bin — Blue", "WHS-6024", "cat-6", 6.35, 12.5, 41, 12],
  ["Heavy Duty Shelf Label", "WHS-6079", "cat-6", 0.18, 0.65, 260, 80],
  ["Pallet Stretch Wrap 400m", "WHS-6126", "cat-6", 7.2, 12.9, 19, 15],
  ["Platform Trolley 150kg", "WHS-6188", "cat-6", 48, 79, 4, 4],
  ["Barcode Scanner Stand", "WHS-6231", "cat-6", 13.75, 24.5, 13, 6],
  ["Cable Ties 200mm — 100 Pack", "HRD-5240", "cat-5", 2.1, 4.8, 67, 20],
];

export const products: Product[] = productRows.map((row, index) => ({
  id: `prod-${index + 1}`,
  name: row[0],
  sku: row[1],
  categoryId: row[2],
  description: `Reliable commercial-grade ${row[0].toLowerCase()} for everyday operations.`,
  unitCost: row[3],
  sellingPrice: row[4],
  quantity: row[5],
  reorderLevel: row[6],
  createdAt: `2024-${String((index % 9) + 1).padStart(2, "0")}-${String((index % 20) + 4).padStart(2, "0")}`,
  updatedAt: `2025-05-${String((index % 24) + 1).padStart(2, "0")}T${String(8 + (index % 9)).padStart(2, "0")}:20:00Z`,
}));

const notes = [
  "Supplier delivery received",
  "Customer order dispatched",
  "Cycle count correction",
  "Damaged items removed",
  "Purchase order received",
  "Trade counter sale",
  "Warehouse recount",
];

export const movements: StockMovement[] = Array.from({ length: 38 }, (_, index) => {
  const product = products[(index * 7) % products.length];
  const type: MovementType =
    index % 5 === 2 ? "adjustment" : index % 3 === 0 ? "incoming" : "outgoing";
  const quantity = (index % 9) + 2;
  const updatedStock = product.quantity;
  const previousStock =
    type === "incoming"
      ? Math.max(0, updatedStock - quantity)
      : type === "outgoing"
        ? updatedStock + quantity
        : Math.max(0, updatedStock + (index % 2 ? quantity : -quantity));
  return {
    id: `mov-${index + 1}`,
    productId: product.id,
    type,
    quantity: type === "adjustment" ? updatedStock - previousStock : quantity,
    previousStock,
    updatedStock,
    date: new Date(Date.UTC(2025, 4, 30 - index, 14 - (index % 7), 15)).toISOString(),
    notes: notes[index % notes.length],
  };
});

export const initialData: StoreData = {
  categories,
  products,
  movements,
  settings: {
    businessName: "Northstar Supply Co.",
    businessInfo: "Independent workplace and warehouse supplies distributor.",
    currency: "GBP",
    userName: "Sam Wheeler",
    userEmail: "sam@northstarsupply.co",
    lowStockAlerts: true,
    weeklyDigest: true,
  },
};
