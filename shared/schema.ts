import { pgTable, text, varchar, integer, bigint, timestamp, numeric, boolean, serial, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import { sql } from "drizzle-orm";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const staffUsers = pgTable("staff_users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  name: text("name").notNull(),
  phone: text("phone"),
  role: text("role").notNull().default("sales"),
  active: boolean("active").notNull().default(true),
  permissions: text("permissions").array().notNull().default(sql`ARRAY[]::text[]`),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const ALL_PERMISSIONS = [
  { key: "quotepro", label: "QuotePro" },
  { key: "leads", label: "Leads CRM" },
  { key: "orders", label: "Orders" },
  { key: "dispatch", label: "Dispatch Operations" },
  { key: "tracking", label: "Tracking" },
  { key: "carriers", label: "Carriers" },
  { key: "accounting", label: "Accounting" },
  { key: "commissions", label: "Commissions" },
  { key: "marketing", label: "Marketing" },
  { key: "claims", label: "Claims" },
  { key: "dealers", label: "Dealers" },
  { key: "users", label: "User Management" },
] as const;

export type Permission = typeof ALL_PERMISSIONS[number]["key"];

export const sequenceCounter = pgTable("sequence_counter", {
  id: varchar("id").primaryKey().default("order_sequence"),
  currentValue: integer("current_value").notNull().default(219088),
});

export const leads = pgTable("leads", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadNumber: varchar("lead_number", { length: 10 }).notNull().unique(),
  name: text("name").notNull(),
  email: text("email"),
  phone: text("phone"),
  pickupCity: text("pickup_city"),
  dropoffCity: text("dropoff_city"),
  vehicleType: text("vehicle_type"),
  vehicleYear: text("vehicle_year"),
  vehicleMake: text("vehicle_make"),
  vehicleModel: text("vehicle_model"),
  shipDate: timestamp("ship_date"),
  source: text("source").notNull().default("manual"),
  kanbanStatus: text("kanban_status").notNull().default("not_contacted"),
  notes: text("notes"),
  assignedTo: text("assigned_to"),
  quotedPrice: numeric("quoted_price"),
  subtotal: numeric("subtotal"),
  taxAmount: numeric("tax_amount"),
  processingFee: numeric("processing_fee"),
  convertedOrderId: varchar("converted_order_id"),
  mergedIntoId: varchar("merged_into_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const leadVehicles = pgTable("lead_vehicles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: varchar("lead_id").notNull().references(() => leads.id),
  vehicleType: text("vehicle_type"),
  year: text("year"),
  make: text("make"),
  model: text("model"),
  vin: text("vin"),
  operable: boolean("operable").default(true),
  notes: text("notes"),
  rate: numeric("rate"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const leadActivities = pgTable("lead_activities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: varchar("lead_id").notNull(),
  type: text("type").notNull(),
  description: text("description").notNull(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const dialpadCallLogs = pgTable("dialpad_call_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  leadId: varchar("lead_id"),
  dialpadCallId: bigint("dialpad_call_id", { mode: "number" }),
  direction: text("direction").notNull(),
  externalNumber: text("external_number"),
  internalNumber: text("internal_number"),
  dialpadUserId: text("dialpad_user_id"),
  dialpadUserName: text("dialpad_user_name"),
  callState: text("call_state"),
  dateStarted: bigint("date_started", { mode: "number" }),
  dateConnected: bigint("date_connected", { mode: "number" }),
  dateEnded: bigint("date_ended", { mode: "number" }),
  duration: integer("duration").default(0),
  recordingUrl: text("recording_url"),
  notes: text("notes"),
  rawPayload: jsonb("raw_payload"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const orderNotes = pgTable("order_notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  content: text("content").notNull(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const orderTasks = pgTable("order_tasks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  title: text("title").notNull(),
  completed: boolean("completed").notNull().default(false),
  dueDate: timestamp("due_date"),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const orders = pgTable("orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderNumber: varchar("order_number", { length: 10 }).notNull().unique(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  pickupCity: text("pickup_city").notNull(),
  dropoffCity: text("dropoff_city").notNull(),
  vehicleType: text("vehicle_type").notNull(),
  shipDate: timestamp("ship_date"),
  year: text("year"),
  make: text("make"),
  model: text("model"),
  vin: text("vin"),
  pickupAddress: text("pickup_address"),
  pickupContact: text("pickup_contact"),
  pickupContactPhone: text("pickup_contact_phone"),
  pickupDate: text("pickup_date"),
  pickupTime: text("pickup_time"),
  pickupNotes: text("pickup_notes"),
  dropoffAddress: text("dropoff_address"),
  dropoffContact: text("dropoff_contact"),
  dropoffContactPhone: text("dropoff_contact_phone"),
  dropoffDate: text("dropoff_date"),
  dropoffTime: text("dropoff_time"),
  dropoffNotes: text("dropoff_notes"),
  billingAddress: text("billing_address"),
  vehicleOperable: boolean("vehicle_operable").default(true),
  vehicleNotes: text("vehicle_notes"),
  subtotal: numeric("subtotal").notNull(),
  taxAmount: numeric("tax_amount").notNull(),
  processingFee: numeric("processing_fee").notNull(),
  total: numeric("total").notNull(),
  status: text("status").notNull().default("quote"),
  isQuoteOnly: boolean("is_quote_only").notNull().default(false),
  depositReceived: boolean("deposit_received").notNull().default(false),
  contractSigned: boolean("contract_signed").notNull().default(false),
  disqualifyReason: text("disqualify_reason"),
  disqualifiedAt: timestamp("disqualified_at"),
  acceptedAt: timestamp("accepted_at"),
  dispatchedAt: timestamp("dispatched_at"),
  deliveredAt: timestamp("delivered_at"),
  cost: numeric("cost"),
  isManualEntry: boolean("is_manual_entry").notNull().default(false),
  dealSource: text("deal_source"),
  serviceType: text("service_type"),
  pickedUpAt: timestamp("picked_up_at"),
  dispatchStage: text("dispatch_stage"),
  sentToAccounting: boolean("sent_to_accounting").notNull().default(false),
  signnowDocumentId: text("signnow_document_id"),
  signnowStatus: text("signnow_status"),
  convertedLeadId: varchar("converted_lead_id"),
  dealerId: varchar("dealer_id"),
  dealerApproved: boolean("dealer_approved"),
  contractFileUrl: text("contract_file_url"),
  contractPickupCity: text("contract_pickup_city"),
  contractDropoffCity: text("contract_dropoff_city"),
  contractPickupAddress: text("contract_pickup_address"),
  contractDropoffAddress: text("contract_dropoff_address"),
  contractTransportDesc: text("contract_transport_desc"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const orderVehicles = pgTable("order_vehicles", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull().references(() => orders.id),
  vehicleType: text("vehicle_type").notNull(),
  year: text("year"),
  make: text("make"),
  model: text("model"),
  vin: text("vin"),
  rate: text("rate"),
  operable: boolean("operable").default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const shipmentLegs = pgTable("shipment_legs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull().references(() => orders.id),
  legNumber: integer("leg_number").notNull().default(1),
  carrierName: text("carrier_name"),
  transportMode: text("transport_mode"),
  originCity: text("origin_city"),
  originAddress: text("origin_address"),
  destinationCity: text("destination_city"),
  destinationAddress: text("destination_address"),
  pickupDate: timestamp("pickup_date"),
  dropoffDate: timestamp("dropoff_date"),
  completed: boolean("completed").notNull().default(false),
  terminalName: text("terminal_name"),
  terminalCost: numeric("terminal_cost"),
  legCost: numeric("leg_cost"),
  loadboardPostId: text("loadboard_post_id"),
  vehicleId: varchar("vehicle_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const orderAccounting = pgTable("order_accounting", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull().references(() => orders.id),
  revenue: numeric("revenue"),
  saleRevenue: numeric("sale_revenue"),
  hstCollected: numeric("hst_collected"),
  processingFeeCollected: numeric("processing_fee_collected"),
  paymentMethod: text("payment_method"),
  amountReceived: numeric("amount_received"),
  salesInvoiceUrl: text("sales_invoice_url"),
  paymentReceiptUrl: text("payment_receipt_url"),
  processingFeeCost: numeric("processing_fee_cost"),
  salesAgent: text("sales_agent"),
  salesAgentSplitPct: numeric("sales_agent_split_pct"),
  dispatchAgent: text("dispatch_agent"),
  dispatchAgentSplitFlat: numeric("dispatch_agent_split_flat"),
  refundAmount: numeric("refund_amount"),
  refundReason: text("refund_reason"),
  deliveryMonth: text("delivery_month"),
  revenueCollectedMonth: text("revenue_collected_month"),
  salesCommissionPaid: boolean("sales_commission_paid").notNull().default(false),
  dispatchCommissionPaid: boolean("dispatch_commission_paid").notNull().default(false),
  reconciled: boolean("reconciled").notNull().default(false),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const carrierCosts = pgTable("carrier_costs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull().references(() => orders.id),
  carrierName: text("carrier_name"),
  costType: text("cost_type"),
  amountPaid: numeric("amount_paid"),
  hstPaid: numeric("hst_paid"),
  invoiceUrl: text("invoice_url"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const serviceCosts = pgTable("service_costs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull().references(() => orders.id),
  serviceType: text("service_type"),
  amountPaid: numeric("amount_paid"),
  hstPaid: numeric("hst_paid"),
  invoiceUrl: text("invoice_url"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const carriers = pgTable("carriers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyName: text("company_name").notNull(),
  contactName: text("contact_name"),
  contactEmail: text("contact_email"),
  contactPhone: text("contact_phone"),
  address: text("address"),
  city: text("city"),
  province: text("province"),
  equipmentType: text("equipment_type"),
  okToLoad: boolean("ok_to_load").notNull().default(false),
  onNitroConnect: boolean("on_nitro_connect").notNull().default(false),
  insuranceProvider: text("insurance_provider"),
  insurancePolicyNumber: text("insurance_policy_number"),
  insuranceExpiry: timestamp("insurance_expiry"),
  insuranceCoverageAmount: text("insurance_coverage_amount"),
  paymentMethod: text("payment_method"),
  paymentTerms: text("payment_terms"),
  bankName: text("bank_name"),
  accountNumber: text("account_number"),
  transitNumber: text("transit_number"),
  notes: text("notes"),
  active: boolean("active").notNull().default(true),
  ratingOnTimePickup: text("rating_on_time_pickup"),
  ratingOnTimeDelivery: text("rating_on_time_delivery"),
  ratingDamageFree: text("rating_damage_free"),
  ratingCommunication: text("rating_communication"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertOrderSchema = createInsertSchema(orders, {
  shipDate: z.coerce.date().optional(),
  vin: z.string().optional(),
  year: z.string().optional(),
  make: z.string().optional(),
  model: z.string().optional(),
  pickupAddress: z.string().optional(),
  pickupContact: z.string().optional(),
  pickupContactPhone: z.string().optional(),
  dropoffAddress: z.string().optional(),
  dropoffContact: z.string().optional(),
  dropoffContactPhone: z.string().optional(),
}).omit({
  id: true,
  orderNumber: true,
  createdAt: true,
  status: true,
});

export const insertQuoteSchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(1),
  pickupCity: z.string().min(1),
  dropoffCity: z.string().min(1),
  vehicleType: z.string().min(1),
  shipDate: z.coerce.date().optional(),
  subtotal: z.string(),
  taxAmount: z.string(),
  processingFee: z.string(),
  total: z.string(),
  isQuoteOnly: z.boolean().optional(),
});

export const insertManualOrderSchema = z.object({
  name: z.string().min(1),
  email: z.string().email().or(z.literal("")),
  phone: z.string().min(1),
  pickupCity: z.string().min(1),
  dropoffCity: z.string().min(1),
  vehicleType: z.string().min(1),
  shipDate: z.coerce.date().optional(),
  year: z.string().optional(),
  make: z.string().optional(),
  model: z.string().optional(),
  vin: z.string().optional(),
  pickupAddress: z.string().optional(),
  dropoffAddress: z.string().optional(),
  subtotal: z.string(),
  taxAmount: z.string(),
  processingFee: z.string(),
  total: z.string(),
  dealSource: z.string().min(1),
});

export const updateOrderDetailsSchema = z.object({
  orderNumber: z.string().min(1).optional(),
  shipDate: z.coerce.date().nullable().optional(),
  pickupAddress: z.string().optional(),
  pickupContact: z.string().optional(),
  pickupContactPhone: z.string().optional(),
  pickupDate: z.string().optional(),
  pickupTime: z.string().optional(),
  pickupNotes: z.string().optional(),
  dropoffAddress: z.string().optional(),
  dropoffContact: z.string().optional(),
  dropoffContactPhone: z.string().optional(),
  dropoffDate: z.string().optional(),
  dropoffTime: z.string().optional(),
  dropoffNotes: z.string().optional(),
  billingAddress: z.string().optional(),
  vehicleOperable: z.boolean().optional(),
  vehicleNotes: z.string().optional(),
  vehicleType: z.string().min(1).optional(),
  year: z.string().optional(),
  make: z.string().optional(),
  model: z.string().optional(),
  vin: z.string().optional(),
  name: z.string().optional(),
  email: z.string().optional(),
  phone: z.string().optional(),
  cost: z.string().regex(/^\d*\.?\d*$/, "Must be a valid number").optional(),
  subtotal: z.string().optional(),
  taxAmount: z.string().optional(),
  processingFee: z.string().optional(),
  total: z.string().optional(),
  signnowDocumentId: z.string().optional(),
  signnowStatus: z.string().optional(),
  convertedLeadId: z.string().optional(),
  contractFileUrl: z.string().nullable().optional(),
  contractPickupCity: z.string().nullable().optional(),
  contractDropoffCity: z.string().nullable().optional(),
  contractPickupAddress: z.string().nullable().optional(),
  contractDropoffAddress: z.string().nullable().optional(),
  contractTransportDesc: z.string().nullable().optional(),
});

export const upsertAccountingSchema = z.object({
  revenue: z.string().optional(),
  saleRevenue: z.string().optional(),
  hstCollected: z.string().optional(),
  processingFeeCollected: z.string().optional(),
  paymentMethod: z.string().optional(),
  amountReceived: z.string().optional(),
  processingFeeCost: z.string().optional(),
  salesAgent: z.string().optional(),
  salesAgentSplitPct: z.string().optional(),
  dispatchAgent: z.string().optional(),
  dispatchAgentSplitFlat: z.string().optional(),
  refundAmount: z.string().optional(),
  refundReason: z.string().optional(),
  salesInvoiceUrl: z.string().optional(),
  paymentReceiptUrl: z.string().optional(),
  deliveryMonth: z.string().optional(),
  revenueCollectedMonth: z.string().optional(),
  salesCommissionPaid: z.boolean().optional(),
  dispatchCommissionPaid: z.boolean().optional(),
  reconciled: z.boolean().optional(),
});

export const insertCarrierCostSchema = z.object({
  carrierName: z.string().optional(),
  costType: z.string().optional(),
  amountPaid: z.string().optional(),
  hstPaid: z.string().optional(),
});

export const insertServiceCostSchema = z.object({
  serviceType: z.string().optional(),
  amountPaid: z.string().optional(),
  hstPaid: z.string().optional(),
});

export const insertShipmentLegSchema = z.object({
  legNumber: z.number().int().min(1),
  carrierName: z.string().optional(),
  transportMode: z.enum(["truck", "tow", "driveaway", "rail"]).optional(),
  originCity: z.string().optional(),
  destinationCity: z.string().optional(),
  pickupDate: z.coerce.date().nullable().optional(),
  dropoffDate: z.coerce.date().nullable().optional(),
  terminalName: z.string().optional(),
  terminalCost: z.string().optional(),
  legCost: z.string().optional(),
});

export const updateShipmentLegSchema = z.object({
  carrierName: z.string().optional(),
  transportMode: z.enum(["truck", "tow", "driveaway", "rail"]).optional(),
  originCity: z.string().optional(),
  originAddress: z.string().nullable().optional(),
  destinationCity: z.string().optional(),
  destinationAddress: z.string().nullable().optional(),
  pickupDate: z.coerce.date().nullable().optional(),
  dropoffDate: z.coerce.date().nullable().optional(),
  completed: z.boolean().optional(),
  terminalName: z.string().nullable().optional(),
  terminalCost: z.string().nullable().optional(),
  legCost: z.string().nullable().optional(),
  vehicleId: z.string().nullable().optional(),
});

export const insertOrderVehicleSchema = z.object({
  vehicleType: z.string().min(1),
  year: z.string().optional(),
  make: z.string().optional(),
  model: z.string().optional(),
  vin: z.string().optional(),
});

export const updateOrderVehicleSchema = z.object({
  vehicleType: z.string().min(1).optional(),
  year: z.string().nullable().optional(),
  make: z.string().nullable().optional(),
  model: z.string().nullable().optional(),
  vin: z.string().nullable().optional(),
});

export type OrderVehicle = typeof orderVehicles.$inferSelect;
export type InsertOrderVehicle = z.infer<typeof insertOrderVehicleSchema>;

export const carrierRates = pgTable("carrier_rates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  carrierId: varchar("carrier_id").notNull(),
  originCity: text("origin_city").notNull(),
  destinationCity: text("destination_city").notNull(),
  rate: numeric("rate").notNull(),
  transportMode: text("transport_mode"),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertCarrierRateSchema = z.object({
  carrierId: z.string().min(1),
  originCity: z.string().min(1),
  destinationCity: z.string().min(1),
  rate: z.string().min(1),
  transportMode: z.string().optional(),
  notes: z.string().optional(),
});

export const updateCarrierRateSchema = insertCarrierRateSchema.partial();

export type CarrierRate = typeof carrierRates.$inferSelect;
export type InsertCarrierRate = z.infer<typeof insertCarrierRateSchema>;

export const insertCarrierSchema = z.object({
  companyName: z.string().min(1),
  contactName: z.string().optional(),
  contactEmail: z.string().email().or(z.literal("")).optional(),
  contactPhone: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
  equipmentType: z.string().optional(),
  okToLoad: z.boolean().optional(),
  onNitroConnect: z.boolean().optional(),
  insuranceProvider: z.string().optional(),
  insurancePolicyNumber: z.string().optional(),
  insuranceExpiry: z.coerce.date().nullable().optional(),
  insuranceCoverageAmount: z.string().optional(),
  paymentMethod: z.string().optional(),
  paymentTerms: z.string().optional(),
  bankName: z.string().optional(),
  accountNumber: z.string().optional(),
  transitNumber: z.string().optional(),
  notes: z.string().optional(),
  active: z.boolean().optional(),
  ratingOnTimePickup: z.coerce.number().min(0).max(5).nullable().optional(),
  ratingOnTimeDelivery: z.coerce.number().min(0).max(5).nullable().optional(),
  ratingDamageFree: z.coerce.number().min(0).max(5).nullable().optional(),
  ratingCommunication: z.coerce.number().min(0).max(5).nullable().optional(),
});

export const updateCarrierSchema = insertCarrierSchema.partial();

export const insertStaffUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(6),
  name: z.string().min(1),
  role: z.enum(["admin", "accountant", "dispatch", "sales"]),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export type UpdateOrderDetails = z.infer<typeof updateOrderDetailsSchema>;
export type InsertManualOrder = z.infer<typeof insertManualOrderSchema>;
export type InsertOrder = z.infer<typeof insertOrderSchema>;
export type Order = typeof orders.$inferSelect;
export type OrderAccounting = typeof orderAccounting.$inferSelect;
export type CarrierCost = typeof carrierCosts.$inferSelect;
export type ServiceCost = typeof serviceCosts.$inferSelect;
export type ShipmentLeg = typeof shipmentLegs.$inferSelect;
export type Carrier = typeof carriers.$inferSelect;
export type StaffUser = typeof staffUsers.$inferSelect;

export const vehicleTracking = pgTable("vehicle_tracking", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderNumber: varchar("order_number", { length: 10 }).notNull(),
  vinLast6: varchar("vin_last6", { length: 6 }).notNull(),
  status: text("status").notNull().default("scheduled"),
  expectedPickupDate: text("expected_pickup_date"),
  expectedDeliveryDate: text("expected_delivery_date"),
  lastUpdateDate: text("last_update_date"),
  notes: text("notes"),
  updatedBy: text("updated_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type VehicleTracking = typeof vehicleTracking.$inferSelect;

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export const KANBAN_STATUSES = [
  { key: "not_contacted", label: "Not Contacted", color: "bg-slate-100 text-slate-700" },
  { key: "no_answer", label: "No Answer", color: "bg-amber-100 text-amber-700" },
  { key: "provided_quote", label: "Provided Quote", color: "bg-blue-100 text-blue-700" },
  { key: "in_progress", label: "In Progress", color: "bg-purple-100 text-purple-700" },
  { key: "booked", label: "Booked", color: "bg-emerald-100 text-emerald-700" },
  { key: "not_interested", label: "Not Interested", color: "bg-red-100 text-red-700" },
  { key: "booked_elsewhere", label: "Booked Elsewhere", color: "bg-orange-100 text-orange-700" },
  { key: "archived", label: "Archived", color: "bg-gray-100 text-gray-500" },
] as const;

export type KanbanStatus = typeof KANBAN_STATUSES[number]["key"];

export const insertLeadSchema = z.object({
  name: z.string().min(1),
  email: z.string().optional(),
  phone: z.string().optional(),
  pickupCity: z.string().optional(),
  dropoffCity: z.string().optional(),
  vehicleType: z.string().optional(),
  vehicleYear: z.string().optional(),
  vehicleMake: z.string().optional(),
  vehicleModel: z.string().optional(),
  shipDate: z.string().optional(),
  source: z.string().optional(),
  kanbanStatus: z.string().optional(),
  notes: z.string().optional(),
  assignedTo: z.string().optional().nullable(),
  quotedPrice: z.string().optional().nullable(),
  subtotal: z.string().optional().nullable(),
  taxAmount: z.string().optional().nullable(),
  processingFee: z.string().optional().nullable(),
});

export const updateLeadSchema = insertLeadSchema.partial();

export type Lead = typeof leads.$inferSelect;
export type InsertLead = z.infer<typeof insertLeadSchema>;
export type LeadActivity = typeof leadActivities.$inferSelect;
export type LeadVehicle = typeof leadVehicles.$inferSelect;
export type OrderNote = typeof orderNotes.$inferSelect;
export type OrderTask = typeof orderTasks.$inferSelect;

export const campaigns = pgTable("campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  sourceCategory: text("source_category").notNull(),
  startDate: timestamp("start_date").notNull(),
  endDate: timestamp("end_date").notNull(),
  amountSpent: numeric("amount_spent").notNull().default("0"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertCampaignSchema = z.object({
  name: z.string().min(1),
  sourceCategory: z.string().min(1),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  amountSpent: z.string().optional(),
});

export const updateCampaignSchema = insertCampaignSchema.partial();

export type Campaign = typeof campaigns.$inferSelect;
export type InsertCampaign = z.infer<typeof insertCampaignSchema>;

export const claims = pgTable("claims", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  orderId: varchar("order_id").notNull(),
  orderNumber: varchar("order_number", { length: 10 }).notNull(),
  status: text("status").notNull().default("filed"),
  description: text("description"),
  responsibility: text("responsibility"),
  paymentMethod: text("payment_method"),
  damageEstimate: numeric("damage_estimate"),
  actualPaid: numeric("actual_paid"),
  claimOutcome: text("claim_outcome"),
  caseManager: text("case_manager"),
  damageEstimateUrl: text("damage_estimate_url"),
  damagePhotos: text("damage_photos").array().notNull().default(sql`ARRAY[]::text[]`),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertClaimSchema = z.object({
  orderId: z.string().min(1),
  orderNumber: z.string().min(1),
  description: z.string().optional(),
  responsibility: z.string().optional(),
  paymentMethod: z.string().optional(),
  damageEstimate: z.string().optional(),
  actualPaid: z.string().optional(),
  claimOutcome: z.string().optional(),
  caseManager: z.string().optional(),
  damageEstimateUrl: z.string().optional(),
  damagePhotos: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export const updateClaimSchema = z.object({
  status: z.string().optional(),
  description: z.string().optional(),
  responsibility: z.string().optional(),
  paymentMethod: z.string().optional(),
  damageEstimate: z.string().optional(),
  actualPaid: z.string().optional(),
  claimOutcome: z.string().optional(),
  caseManager: z.string().optional(),
  damageEstimateUrl: z.string().nullable().optional(),
  damagePhotos: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export type Claim = typeof claims.$inferSelect;
export type InsertClaim = z.infer<typeof insertClaimSchema>;

export const dealers = pgTable("dealers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  status: text("status").notNull().default("prospect"),
  companyName: text("company_name").notNull(),
  email: text("email"),
  phone: text("phone"),
  dealerLicence: text("dealer_licence"),
  contactPerson: text("contact_person"),
  contactTitle: text("contact_title"),
  address: text("address"),
  city: text("city"),
  province: text("province"),
  postalCode: text("postal_code"),
  paymentMethod: text("payment_method"),
  paymentTerms: text("payment_terms"),
  bankName: text("bank_name"),
  accountNumber: text("account_number"),
  transitNumber: text("transit_number"),
  accountingContactName: text("accounting_contact_name"),
  accountingContactEmail: text("accounting_contact_email"),
  accountingContactPhone: text("accounting_contact_phone"),
  notes: text("notes"),
  paymentType: text("payment_type"),
  factoringCompany: text("factoring_company"),
  factoringRate: text("factoring_rate"),
  approvedForFactoring: boolean("approved_for_factoring").default(false),
  googlePlaceId: text("google_place_id"),
  googleRating: text("google_rating"),
  googleReviewsCount: integer("google_reviews_count"),
  website: text("website"),
  businessType: text("business_type"),
  businessHours: text("business_hours"),
  googleMapsUrl: text("google_maps_url"),
  scrapedAt: timestamp("scraped_at"),
  assignedTo: text("assigned_to"),
  assignedToName: text("assigned_to_name"),
  kdmName: text("kdm_name"),
  kdmEmail: text("kdm_email"),
  kdmPhone: text("kdm_phone"),
  kdmTitle: text("kdm_title"),
  kdmContacts: jsonb("kdm_contacts").default([]),
  buysFrom: text("buys_from"),
  buyingSource: text("buying_source"),
  shippingVolume: text("shipping_volume"),
  lanes: text("lanes"),
  vehicleTypes: text("vehicle_types"),
  avgUnitsPerMonth: text("avg_units_per_month"),
  auctionHouses: text("auction_houses"),
  currentTransporter: text("current_transporter"),
  painPoints: text("pain_points"),
  disqualifiedReason: text("disqualified_reason"),
  disqualifiedAt: timestamp("disqualified_at"),
  lastContactedAt: timestamp("last_contacted_at"),
  leadSource: text("lead_source"),
  onboardedAt: timestamp("onboarded_at"),
  activatedAt: timestamp("activated_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDealerSchema = z.object({
  companyName: z.string().min(1),
  email: z.string().email().or(z.literal("")).optional(),
  phone: z.string().optional(),
  dealerLicence: z.string().optional(),
  contactPerson: z.string().optional(),
  contactTitle: z.string().optional(),
  address: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
  postalCode: z.string().optional(),
  paymentMethod: z.string().optional(),
  paymentTerms: z.string().optional(),
  bankName: z.string().optional(),
  accountNumber: z.string().optional(),
  transitNumber: z.string().optional(),
  accountingContactName: z.string().optional(),
  accountingContactEmail: z.string().optional(),
  accountingContactPhone: z.string().optional(),
  notes: z.string().optional(),
  paymentType: z.string().optional(),
  factoringCompany: z.string().optional(),
  factoringRate: z.string().optional(),
  approvedForFactoring: z.boolean().optional(),
});

export const updateDealerSchema = insertDealerSchema.partial().extend({
  status: z.enum(["scraped", "prospect", "lead", "onboarded", "active", "disqualified"]).optional(),
  onboardedAt: z.coerce.date().nullable().optional(),
  activatedAt: z.coerce.date().nullable().optional(),
  googlePlaceId: z.string().optional(),
  googleRating: z.string().optional(),
  googleReviewsCount: z.number().optional(),
  website: z.string().optional(),
  businessType: z.string().optional(),
  businessHours: z.string().optional(),
  googleMapsUrl: z.string().optional(),
  scrapedAt: z.coerce.date().nullable().optional(),
  assignedTo: z.string().nullable().optional(),
  assignedToName: z.string().nullable().optional(),
  kdmName: z.string().nullable().optional(),
  kdmEmail: z.string().nullable().optional(),
  kdmPhone: z.string().nullable().optional(),
  kdmTitle: z.string().nullable().optional(),
  kdmContacts: z.array(z.object({
    name: z.string().optional(),
    title: z.string().optional(),
    email: z.string().optional(),
    phone: z.string().optional(),
  })).max(3).optional(),
  buysFrom: z.string().nullable().optional(),
  buyingSource: z.string().nullable().optional(),
  shippingVolume: z.string().nullable().optional(),
  lanes: z.string().nullable().optional(),
  vehicleTypes: z.string().nullable().optional(),
  avgUnitsPerMonth: z.string().nullable().optional(),
  auctionHouses: z.string().nullable().optional(),
  currentTransporter: z.string().nullable().optional(),
  painPoints: z.string().nullable().optional(),
  disqualifiedReason: z.string().nullable().optional(),
  disqualifiedAt: z.coerce.date().nullable().optional(),
  lastContactedAt: z.coerce.date().nullable().optional(),
  leadSource: z.string().nullable().optional(),
});

export type Dealer = typeof dealers.$inferSelect;

export const dealerActivities = pgTable("dealer_activities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dealerId: varchar("dealer_id").notNull(),
  type: text("type").notNull(),
  subject: text("subject"),
  description: text("description"),
  contactMethod: text("contact_method"),
  meetingType: text("meeting_type"),
  loggedBy: text("logged_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDealerActivitySchema = z.object({
  type: z.string().min(1),
  subject: z.string().optional(),
  description: z.string().optional(),
  contactMethod: z.string().optional(),
  meetingType: z.string().optional(),
});

export type DealerActivity = typeof dealerActivities.$inferSelect;

export const dealerRooftops = pgTable("dealer_rooftops", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dealerId: varchar("dealer_id").notNull(),
  name: text("name").notNull(),
  address: text("address"),
  city: text("city"),
  province: text("province"),
  postalCode: text("postal_code"),
  phone: text("phone"),
  contactPerson: text("contact_person"),
  isPrimary: boolean("is_primary").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDealerRooftopSchema = z.object({
  name: z.string().min(1),
  address: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
  postalCode: z.string().optional(),
  phone: z.string().optional(),
  contactPerson: z.string().optional(),
  isPrimary: z.boolean().optional(),
});

export type DealerRooftop = typeof dealerRooftops.$inferSelect;

export const dealerOrders = pgTable("dealer_orders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dealerId: varchar("dealer_id").notNull(),
  orderNumber: text("order_number"),
  vehicleInfo: text("vehicle_info"),
  pickupLocation: text("pickup_location"),
  dropoffLocation: text("dropoff_location"),
  price: text("price"),
  status: text("status").notNull().default("pending"),
  paymentStatus: text("payment_status").notNull().default("pending"),
  sentToAccounting: boolean("sent_to_accounting").notNull().default(false),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertDealerOrderSchema = z.object({
  orderNumber: z.string().optional(),
  vehicleInfo: z.string().optional(),
  pickupLocation: z.string().optional(),
  dropoffLocation: z.string().optional(),
  price: z.string().optional(),
  notes: z.string().optional(),
});

export const updateDealerOrderSchema = insertDealerOrderSchema.partial().extend({
  status: z.string().optional(),
  paymentStatus: z.string().optional(),
  sentToAccounting: z.boolean().optional(),
});

export type DealerOrder = typeof dealerOrders.$inferSelect;

export const terminals = pgTable("terminals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  address: text("address"),
  city: text("city"),
  province: text("province"),
  postalCode: text("postal_code"),
  contactName: text("contact_name"),
  contactPhone: text("contact_phone"),
  contactEmail: text("contact_email"),
  dailyStorageRate: numeric("daily_storage_rate"),
  operatingHours: text("operating_hours"),
  notes: text("notes"),
  agreementUrl: text("agreement_url"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertTerminalSchema = z.object({
  name: z.string().min(1),
  address: z.string().optional(),
  city: z.string().optional(),
  province: z.string().optional(),
  postalCode: z.string().optional(),
  contactName: z.string().optional(),
  contactPhone: z.string().optional(),
  contactEmail: z.string().optional(),
  dailyStorageRate: z.string().optional(),
  operatingHours: z.string().optional(),
  notes: z.string().optional(),
  agreementUrl: z.string().optional(),
  isActive: z.boolean().optional(),
});

export const updateTerminalSchema = insertTerminalSchema.partial();

export type Terminal = typeof terminals.$inferSelect;

export const dealerActivityEvents = pgTable("dealer_activity_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dealerId: varchar("dealer_id").notNull(),
  dealerUserId: varchar("dealer_user_id"),
  eventType: text("event_type").notNull(),
  entityType: text("entity_type"),
  entityId: varchar("entity_id"),
  metadataJson: jsonb("metadata_json"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  crmSyncStatus: text("crm_sync_status").notNull().default("pending"),
  crmSyncAttempts: integer("crm_sync_attempts").notNull().default(0),
  crmSyncedAt: timestamp("crm_synced_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type DealerActivityEvent = typeof dealerActivityEvents.$inferSelect;

export const crmSyncLogs = pgTable("crm_sync_logs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dealerId: varchar("dealer_id"),
  dealerActivityEventId: varchar("dealer_activity_event_id"),
  syncType: text("sync_type").notNull(),
  requestPayload: jsonb("request_payload"),
  responsePayload: jsonb("response_payload"),
  status: text("status").notNull(),
  errorMessage: text("error_message"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export type CrmSyncLog = typeof crmSyncLogs.$inferSelect;

export const dealerLoginSessions = pgTable("dealer_login_sessions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  dealerId: varchar("dealer_id").notNull(),
  dealerUserId: varchar("dealer_user_id"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  success: boolean("success").notNull().default(true),
  failureReason: text("failure_reason"),
  loggedInAt: timestamp("logged_in_at").notNull().defaultNow(),
  loggedOutAt: timestamp("logged_out_at"),
});

export type DealerLoginSession = typeof dealerLoginSessions.$inferSelect;
