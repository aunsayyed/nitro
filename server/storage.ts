import { orders, orderAccounting, carrierCosts, serviceCosts, staffUsers, shipmentLegs, carriers, carrierRates, orderVehicles, leads, leadActivities, leadVehicles, orderNotes, orderTasks, sequenceCounter, vehicleTracking, campaigns, claims, dealers, dealerActivities, dealerRooftops, dealerOrders, dialpadCallLogs, terminals, dealerActivityEvents, crmSyncLogs, dealerLoginSessions, type Order, type InsertOrder, type InsertManualOrder, type UpdateOrderDetails, type OrderAccounting, type CarrierCost, type ServiceCost, type ShipmentLeg, type Carrier, type CarrierRate, type User, type InsertUser, users, type StaffUser, type OrderVehicle, type Lead, type LeadActivity, type LeadVehicle, type OrderNote, type OrderTask, type VehicleTracking, type Campaign, type Claim, type Dealer, type DealerActivity, type DealerRooftop, type DealerOrder, type Terminal, type DealerActivityEvent, type CrmSyncLog, type DealerLoginSession } from "@shared/schema";
import { db } from "./db";
import { eq, or, ilike, and, gte, lt, isNull, not, desc, sql } from "drizzle-orm";

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  
  createOrder(order: InsertOrder): Promise<Order>;
  getOrder(id: string): Promise<Order | undefined>;
  getOrders(): Promise<Order[]>;
  getQuotesNoSale(): Promise<Order[]>;
  updateOrderStatus(id: string, status: string): Promise<Order | undefined>;
  updateOrderFlags(id: string, flags: { depositReceived?: boolean; contractSigned?: boolean; disqualifyReason?: string | null; isDisqualified?: boolean; movedToLeads?: boolean }): Promise<Order | undefined>;
  disqualifyOrder(id: string, reason: string): Promise<Order | undefined>;
  searchOrders(query: string): Promise<Order[]>;
  deleteOrder(id: string): Promise<boolean>;
  updateOrderPrice(id: string, subtotal: string, taxAmount: string, processingFee: string, total: string): Promise<Order | undefined>;
  createQuote(quote: { name: string; email: string; phone: string; pickupCity: string; dropoffCity: string; vehicleType: string; shipDate?: Date; subtotal: string; taxAmount: string; processingFee: string; total: string; isQuoteOnly: boolean }): Promise<Order>;
  createManualOrder(data: InsertManualOrder & { orderNumber: string }): Promise<Order>;
  updateOrderDetails(id: string, details: UpdateOrderDetails): Promise<Order | undefined>;
  
  getOrderAccounting(orderId: string): Promise<OrderAccounting | undefined>;
  getAllAccountingRecords(): Promise<OrderAccounting[]>;
  upsertOrderAccounting(orderId: string, data: Partial<OrderAccounting>): Promise<OrderAccounting>;
  getCarrierCosts(orderId: string): Promise<CarrierCost[]>;
  addCarrierCost(orderId: string, data: Partial<CarrierCost>): Promise<CarrierCost>;
  updateCarrierCost(id: string, data: Partial<CarrierCost>): Promise<CarrierCost | undefined>;
  deleteCarrierCost(id: string): Promise<boolean>;
  getServiceCosts(orderId: string): Promise<ServiceCost[]>;
  addServiceCost(orderId: string, data: Partial<ServiceCost>): Promise<ServiceCost>;
  updateServiceCost(id: string, data: Partial<ServiceCost>): Promise<ServiceCost | undefined>;
  deleteServiceCost(id: string): Promise<boolean>;
  getAllCarrierCosts(): Promise<CarrierCost[]>;
  getAllServiceCosts(): Promise<ServiceCost[]>;

  updateOrderServiceType(id: string, serviceType: string): Promise<Order | undefined>;
  updateOrderDispatchStage(id: string, dispatchStage: string, extraUpdates?: Record<string, any>): Promise<Order | undefined>;

  getShipmentLegs(orderId: string): Promise<ShipmentLeg[]>;
  getShipmentLeg(id: string): Promise<ShipmentLeg | undefined>;
  addShipmentLeg(orderId: string, data: Partial<ShipmentLeg>): Promise<ShipmentLeg>;
  updateShipmentLeg(id: string, data: Partial<ShipmentLeg>): Promise<ShipmentLeg | undefined>;
  deleteShipmentLeg(id: string): Promise<boolean>;

  getOrderVehicles(orderId: string): Promise<OrderVehicle[]>;
  getOrderVehicle(id: string): Promise<OrderVehicle | undefined>;
  addOrderVehicle(orderId: string, data: Partial<OrderVehicle>): Promise<OrderVehicle>;
  updateOrderVehicle(id: string, data: Partial<OrderVehicle>): Promise<OrderVehicle | undefined>;
  deleteOrderVehicle(id: string): Promise<boolean>;

  getStaffUser(id: string): Promise<StaffUser | undefined>;
  getStaffUserByEmail(email: string): Promise<StaffUser | undefined>;
  getAllStaffUsers(): Promise<StaffUser[]>;
  createStaffUser(data: { email: string; passwordHash: string; name: string; role: string; permissions?: string[] }): Promise<StaffUser>;
  updateStaffUser(id: string, data: Partial<StaffUser>): Promise<StaffUser | undefined>;
  deleteStaffUser(id: string): Promise<boolean>;
  getAllAccountingWithOrders(): Promise<{ accounting: OrderAccounting; order: Order }[]>;

  getCarriers(): Promise<Carrier[]>;
  getCarrier(id: string): Promise<Carrier | undefined>;
  createCarrier(data: Partial<Carrier>): Promise<Carrier>;
  updateCarrier(id: string, data: Partial<Carrier>): Promise<Carrier | undefined>;
  deleteCarrier(id: string): Promise<boolean>;

  getCarrierRates(): Promise<CarrierRate[]>;
  getCarrierRatesByCarrier(carrierId: string): Promise<CarrierRate[]>;
  addCarrierRate(data: Partial<CarrierRate>): Promise<CarrierRate>;
  updateCarrierRate(id: string, data: Partial<CarrierRate>): Promise<CarrierRate | undefined>;
  deleteCarrierRate(id: string): Promise<boolean>;

  getNextSequenceNumber(): Promise<string>;

  getLeads(): Promise<Lead[]>;
  getLead(id: string): Promise<Lead | undefined>;
  findLeadByContact(email: string, phone: string, pickupCity: string, dropoffCity: string): Promise<Lead | undefined>;
  createLead(data: Partial<Lead>): Promise<Lead>;
  updateLead(id: string, data: Partial<Lead>): Promise<Lead | undefined>;
  deleteLead(id: string): Promise<boolean>;
  updateLeadKanbanStatus(id: string, status: string): Promise<Lead | undefined>;

  mergeLeads(primaryId: string, secondaryId: string): Promise<Lead | undefined>;
  getMergedLeads(primaryId: string): Promise<Lead[]>;

  getLeadActivities(leadId: string): Promise<LeadActivity[]>;
  addLeadActivity(leadId: string, data: Partial<LeadActivity>): Promise<LeadActivity>;

  getDialpadCallLogs(leadId: string, phone?: string): Promise<any[]>;
  addDialpadCallLog(data: any): Promise<any>;
  updateDialpadCallLogNotes(id: string, notes: string): Promise<any>;
  findLeadByPhone(phone: string): Promise<Lead | undefined>;
  findDialpadCallLogByCallId(callId: number): Promise<any | undefined>;

  getLeadVehicles(leadId: string): Promise<LeadVehicle[]>;
  addLeadVehicle(leadId: string, data: Partial<LeadVehicle>): Promise<LeadVehicle>;
  updateLeadVehicle(id: string, data: Partial<LeadVehicle>): Promise<LeadVehicle | undefined>;
  deleteLeadVehicle(id: string): Promise<boolean>;

  getOrderNotes(orderId: string): Promise<OrderNote[]>;
  addOrderNote(orderId: string, data: Partial<OrderNote>): Promise<OrderNote>;
  deleteOrderNote(id: string): Promise<boolean>;

  getOrderTasks(orderId: string): Promise<OrderTask[]>;
  addOrderTask(orderId: string, data: Partial<OrderTask>): Promise<OrderTask>;
  updateOrderTask(id: string, data: Partial<OrderTask>): Promise<OrderTask | undefined>;
  deleteOrderTask(id: string): Promise<boolean>;

  getTrackingEntries(): Promise<VehicleTracking[]>;
  getTrackingEntry(id: string): Promise<VehicleTracking | undefined>;
  lookupTracking(orderNumber: string, vinLast6: string): Promise<VehicleTracking | undefined>;
  createTrackingEntry(data: Partial<VehicleTracking>): Promise<VehicleTracking>;
  updateTrackingEntry(id: string, data: Partial<VehicleTracking>): Promise<VehicleTracking | undefined>;
  deleteTrackingEntry(id: string): Promise<boolean>;

  getCampaigns(): Promise<Campaign[]>;
  getCampaign(id: string): Promise<Campaign | undefined>;
  createCampaign(data: Partial<Campaign>): Promise<Campaign>;
  updateCampaign(id: string, data: Partial<Campaign>): Promise<Campaign | undefined>;
  deleteCampaign(id: string): Promise<boolean>;

  getClaims(): Promise<Claim[]>;
  getClaim(id: string): Promise<Claim | undefined>;
  createClaim(data: Partial<Claim>): Promise<Claim>;
  updateClaim(id: string, data: Partial<Claim>): Promise<Claim | undefined>;
  deleteClaim(id: string): Promise<boolean>;

  getDealers(): Promise<Dealer[]>;
  getDealer(id: string): Promise<Dealer | undefined>;
  createDealer(data: Partial<Dealer>): Promise<Dealer>;
  updateDealer(id: string, data: Partial<Dealer>): Promise<Dealer | undefined>;
  deleteDealer(id: string): Promise<boolean>;

  getDealerActivities(dealerId: string): Promise<DealerActivity[]>;
  addDealerActivity(dealerId: string, data: Partial<DealerActivity>): Promise<DealerActivity>;

  getDealerRooftops(dealerId: string): Promise<DealerRooftop[]>;
  addDealerRooftop(dealerId: string, data: Partial<DealerRooftop>): Promise<DealerRooftop>;
  updateDealerRooftop(id: string, data: Partial<DealerRooftop>): Promise<DealerRooftop | undefined>;
  deleteDealerRooftop(id: string): Promise<boolean>;

  getDealerOrders(dealerId: string): Promise<DealerOrder[]>;
  getAllDealerOrders(): Promise<DealerOrder[]>;
  addDealerOrder(dealerId: string, data: Partial<DealerOrder>): Promise<DealerOrder>;
  updateDealerOrder(id: string, data: Partial<DealerOrder>): Promise<DealerOrder | undefined>;
  deleteDealerOrder(id: string): Promise<boolean>;

  getTerminals(): Promise<Terminal[]>;
  getTerminal(id: string): Promise<Terminal | undefined>;
  createTerminal(data: Partial<Terminal>): Promise<Terminal>;
  updateTerminal(id: string, data: Partial<Terminal>): Promise<Terminal | undefined>;
  deleteTerminal(id: string): Promise<boolean>;

  getDealerActivityEvents(dealerId: string, limit?: number): Promise<DealerActivityEvent[]>;
  getDealerActivityEventsByStatus(status: string, limit?: number): Promise<DealerActivityEvent[]>;
  getCrmSyncLogs(dealerId?: string, limit?: number): Promise<CrmSyncLog[]>;
  getDealerLoginSessions(dealerId: string, limit?: number): Promise<DealerLoginSession[]>;
  getCrmSyncStats(): Promise<{ pending: number; synced: number; failed: number }>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [newUser] = await db.insert(users).values(user).returning();
    return newUser;
  }

  async createOrder(order: InsertOrder): Promise<Order> {
    const orderNumber = await this.getNextSequenceNumber();
    const [newOrder] = await db.insert(orders).values({
      ...order,
      orderNumber,
      status: "placed"
    }).returning();
    return newOrder;
  }

  async getOrder(id: string): Promise<Order | undefined> {
    const [order] = await db.select().from(orders).where(eq(orders.id, id));
    return order;
  }

  async getOrders(): Promise<Order[]> {
    return await db.select().from(orders)
      .where(and(eq(orders.isQuoteOnly, false), isNull(orders.dealerId)))
      .orderBy(desc(orders.createdAt));
  }

  async getQuotesNoSale(): Promise<Order[]> {
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    
    return await db.select().from(orders)
      .where(and(
        eq(orders.isQuoteOnly, true),
        gte(orders.createdAt, thirtyDaysAgo),
        isNull(orders.dealerId)
      ))
      .orderBy(desc(orders.createdAt));
  }

  async updateOrderStatus(id: string, status: string): Promise<Order | undefined> {
    const updates: any = { status };
    const now = new Date();
    
    if (status === "placed") {
      updates.isQuoteOnly = false;
    }
    
    if (status === "accepted") {
      updates.acceptedAt = now;
    } else if (status === "dispatched") {
      updates.dispatchedAt = now;
      updates.dispatchStage = "needs_dispatch";
    } else if (status === "picked_up") {
      updates.pickedUpAt = now;
    } else if (status === "delivered") {
      updates.deliveredAt = now;
    }
    
    const [updated] = await db.update(orders).set(updates).where(eq(orders.id, id)).returning();
    return updated;
  }

  async updateOrderFlags(id: string, flags: { depositReceived?: boolean; contractSigned?: boolean; disqualifyReason?: string | null; isDisqualified?: boolean; movedToLeads?: boolean }): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set(flags).where(eq(orders.id, id)).returning();
    return updated;
  }

  async disqualifyOrder(id: string, reason: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({
      status: "disqualified",
      disqualifyReason: reason,
      disqualifiedAt: new Date()
    }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async searchOrders(query: string): Promise<Order[]> {
    const searchTerm = `%${query}%`;
    return await db.select().from(orders).where(
      and(
        isNull(orders.dealerId),
        or(
          ilike(orders.orderNumber, searchTerm),
          ilike(orders.name, searchTerm),
          ilike(orders.phone, searchTerm),
          ilike(orders.email, searchTerm)
        )
      )
    );
  }

  async deleteOrder(id: string): Promise<boolean> {
    const order = await this.getOrder(id);
    if (!order) return false;
    try {
      await db.delete(orderVehicles).where(eq(orderVehicles.orderId, id));
    } catch (e) {}
    try {
      await db.delete(orderAccounting).where(eq(orderAccounting.orderId, id));
    } catch (e) {}
    try {
      await db.delete(carrierCosts).where(eq(carrierCosts.orderId, id));
    } catch (e) {}
    try {
      await db.delete(serviceCosts).where(eq(serviceCosts.orderId, id));
    } catch (e) {}
    try {
      await db.delete(shipmentLegs).where(eq(shipmentLegs.orderId, id));
    } catch (e) {}
    try {
      await db.delete(orderNotes).where(eq(orderNotes.orderId, id));
    } catch (e) {}
    try {
      await db.delete(orderTasks).where(eq(orderTasks.orderId, id));
    } catch (e) {}
    try {
      if (order.orderNumber) {
        await db.delete(vehicleTracking).where(eq(vehicleTracking.orderNumber, order.orderNumber));
      }
    } catch (e) {}
    const result = await db.delete(orders).where(eq(orders.id, id)).returning();
    return result.length > 0;
  }

  async updateOrderPrice(id: string, subtotal: string, taxAmount: string, processingFee: string, total: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({
      subtotal,
      taxAmount,
      processingFee,
      total
    }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async createQuote(quote: { name: string; email: string; phone: string; pickupCity: string; dropoffCity: string; vehicleType: string; shipDate?: Date; subtotal: string; taxAmount: string; processingFee: string; total: string; isQuoteOnly: boolean }): Promise<Order> {
    const orderNumber = await this.getNextSequenceNumber();
    const [newQuote] = await db.insert(orders).values({
      ...quote,
      orderNumber,
      status: "quote"
    }).returning();
    return newQuote;
  }

  async updateOrderDetails(id: string, details: UpdateOrderDetails): Promise<Order | undefined> {
    const updates: any = {};
    const fields = [
      "orderNumber", "shipDate", "pickupAddress", "pickupContact", "pickupContactPhone",
      "pickupDate", "pickupTime", "pickupNotes", "dropoffAddress", "dropoffContact",
      "dropoffContactPhone", "dropoffDate", "dropoffTime", "dropoffNotes",
      "billingAddress", "vehicleOperable", "vehicleNotes", "vehicleType",
      "year", "make", "model", "vin", "name", "email", "phone",
      "subtotal", "taxAmount", "processingFee", "total",
      "signnowDocumentId", "signnowStatus",
      "convertedLeadId", "contractFileUrl",
      "contractPickupCity", "contractDropoffCity",
      "contractPickupAddress", "contractDropoffAddress",
      "contractTransportDesc"
    ];
    for (const field of fields) {
      if ((details as any)[field] !== undefined) updates[field] = (details as any)[field];
    }
    if (details.cost !== undefined) updates.cost = details.cost || null;

    if (Object.keys(updates).length === 0) {
      const [existing] = await db.select().from(orders).where(eq(orders.id, id));
      return existing;
    }

    const [updated] = await db.update(orders).set(updates).where(eq(orders.id, id)).returning();
    return updated;
  }

  async createManualOrder(data: InsertManualOrder & { orderNumber: string }): Promise<Order> {
    const [newOrder] = await db.insert(orders).values({
      orderNumber: data.orderNumber,
      name: data.name,
      email: data.email || "",
      phone: data.phone,
      pickupCity: data.pickupCity,
      dropoffCity: data.dropoffCity,
      vehicleType: data.vehicleType,
      shipDate: data.shipDate,
      year: data.year,
      make: data.make,
      model: data.model,
      vin: data.vin,
      pickupAddress: data.pickupAddress,
      dropoffAddress: data.dropoffAddress,
      subtotal: data.subtotal,
      taxAmount: data.taxAmount,
      processingFee: data.processingFee,
      total: data.total,
      status: "placed",
      isQuoteOnly: false,
      isManualEntry: true,
      dealSource: data.dealSource,
    }).returning();
    return newOrder;
  }

  async getOrderAccounting(orderId: string): Promise<OrderAccounting | undefined> {
    const [acc] = await db.select().from(orderAccounting).where(eq(orderAccounting.orderId, orderId));
    return acc;
  }

  async getAllAccountingRecords(): Promise<OrderAccounting[]> {
    return await db.select().from(orderAccounting);
  }

  async upsertOrderAccounting(orderId: string, data: Partial<OrderAccounting>): Promise<OrderAccounting> {
    const numericFields = ['revenue', 'saleRevenue', 'hstCollected', 'processingFeeCollected', 'amountReceived', 'processingFeeCost', 'salesAgentSplitPct', 'dispatchAgentSplitFlat', 'refundAmount'];
    const cleaned: Record<string, any> = { ...data };
    for (const field of numericFields) {
      if (field in cleaned && (cleaned[field] === "" || cleaned[field] === null || cleaned[field] === undefined)) {
        cleaned[field] = null;
      }
    }
    const existing = await this.getOrderAccounting(orderId);
    if (existing) {
      const [updated] = await db.update(orderAccounting).set({ ...cleaned, updatedAt: new Date() }).where(eq(orderAccounting.orderId, orderId)).returning();
      return updated;
    }
    const [created] = await db.insert(orderAccounting).values({ ...cleaned, orderId, updatedAt: new Date() }).returning();
    return created;
  }

  async getCarrierCosts(orderId: string): Promise<CarrierCost[]> {
    return await db.select().from(carrierCosts).where(eq(carrierCosts.orderId, orderId)).orderBy(carrierCosts.createdAt);
  }

  async addCarrierCost(orderId: string, data: Partial<CarrierCost>): Promise<CarrierCost> {
    const [created] = await db.insert(carrierCosts).values({ ...data, orderId }).returning();
    return created;
  }

  async updateCarrierCost(id: string, data: Partial<CarrierCost>): Promise<CarrierCost | undefined> {
    const [updated] = await db.update(carrierCosts).set(data).where(eq(carrierCosts.id, id)).returning();
    return updated;
  }

  async deleteCarrierCost(id: string): Promise<boolean> {
    const result = await db.delete(carrierCosts).where(eq(carrierCosts.id, id)).returning();
    return result.length > 0;
  }

  async getServiceCosts(orderId: string): Promise<ServiceCost[]> {
    return await db.select().from(serviceCosts).where(eq(serviceCosts.orderId, orderId)).orderBy(serviceCosts.createdAt);
  }

  async getAllCarrierCosts(): Promise<CarrierCost[]> {
    return await db.select().from(carrierCosts);
  }

  async getAllServiceCosts(): Promise<ServiceCost[]> {
    return await db.select().from(serviceCosts);
  }

  async addServiceCost(orderId: string, data: Partial<ServiceCost>): Promise<ServiceCost> {
    const [created] = await db.insert(serviceCosts).values({ ...data, orderId }).returning();
    return created;
  }

  async updateServiceCost(id: string, data: Partial<ServiceCost>): Promise<ServiceCost | undefined> {
    const [updated] = await db.update(serviceCosts).set(data).where(eq(serviceCosts.id, id)).returning();
    return updated;
  }

  async deleteServiceCost(id: string): Promise<boolean> {
    const result = await db.delete(serviceCosts).where(eq(serviceCosts.id, id)).returning();
    return result.length > 0;
  }

  async updateOrderServiceType(id: string, serviceType: string): Promise<Order | undefined> {
    const [updated] = await db.update(orders).set({ serviceType }).where(eq(orders.id, id)).returning();
    return updated;
  }

  async updateOrderDispatchStage(id: string, dispatchStage: string, extraUpdates?: Record<string, any>): Promise<Order | undefined> {
    const updates: any = { dispatchStage, ...extraUpdates };
    const [updated] = await db.update(orders).set(updates).where(eq(orders.id, id)).returning();
    return updated;
  }

  async getShipmentLegs(orderId: string): Promise<ShipmentLeg[]> {
    return await db.select().from(shipmentLegs).where(eq(shipmentLegs.orderId, orderId)).orderBy(shipmentLegs.legNumber);
  }

  async getShipmentLeg(id: string): Promise<ShipmentLeg | undefined> {
    const [leg] = await db.select().from(shipmentLegs).where(eq(shipmentLegs.id, id));
    return leg;
  }

  async addShipmentLeg(orderId: string, data: Partial<ShipmentLeg>): Promise<ShipmentLeg> {
    const [created] = await db.insert(shipmentLegs).values({ ...data, orderId }).returning();
    return created;
  }

  async updateShipmentLeg(id: string, data: Partial<ShipmentLeg>): Promise<ShipmentLeg | undefined> {
    const [updated] = await db.update(shipmentLegs).set(data).where(eq(shipmentLegs.id, id)).returning();
    return updated;
  }

  async deleteShipmentLeg(id: string): Promise<boolean> {
    const result = await db.delete(shipmentLegs).where(eq(shipmentLegs.id, id)).returning();
    return result.length > 0;
  }

  async getOrderVehicles(orderId: string): Promise<OrderVehicle[]> {
    return await db.select().from(orderVehicles).where(eq(orderVehicles.orderId, orderId)).orderBy(orderVehicles.createdAt);
  }

  async getOrderVehicle(id: string): Promise<OrderVehicle | undefined> {
    const [vehicle] = await db.select().from(orderVehicles).where(eq(orderVehicles.id, id));
    return vehicle;
  }

  async addOrderVehicle(orderId: string, data: Partial<OrderVehicle>): Promise<OrderVehicle> {
    const [created] = await db.insert(orderVehicles).values({ ...data, orderId }).returning();
    return created;
  }

  async updateOrderVehicle(id: string, data: Partial<OrderVehicle>): Promise<OrderVehicle | undefined> {
    const [updated] = await db.update(orderVehicles).set(data).where(eq(orderVehicles.id, id)).returning();
    return updated;
  }

  async deleteOrderVehicle(id: string): Promise<boolean> {
    const result = await db.delete(orderVehicles).where(eq(orderVehicles.id, id)).returning();
    return result.length > 0;
  }

  async getStaffUser(id: string): Promise<StaffUser | undefined> {
    const [user] = await db.select().from(staffUsers).where(eq(staffUsers.id, id));
    return user;
  }

  async getStaffUserByEmail(email: string): Promise<StaffUser | undefined> {
    const [user] = await db.select().from(staffUsers).where(eq(staffUsers.email, email.toLowerCase()));
    return user;
  }

  async getAllStaffUsers(): Promise<StaffUser[]> {
    return await db.select().from(staffUsers).orderBy(staffUsers.name);
  }

  async createStaffUser(data: { email: string; passwordHash: string; name: string; role: string; permissions?: string[] }): Promise<StaffUser> {
    const [user] = await db.insert(staffUsers).values({
      email: data.email.toLowerCase(),
      passwordHash: data.passwordHash,
      name: data.name,
      role: data.role,
      permissions: data.permissions || [],
    }).returning();
    return user;
  }

  async updateStaffUser(id: string, data: Partial<StaffUser>): Promise<StaffUser | undefined> {
    const [updated] = await db.update(staffUsers).set(data).where(eq(staffUsers.id, id)).returning();
    return updated;
  }

  async deleteStaffUser(id: string): Promise<boolean> {
    const result = await db.delete(staffUsers).where(eq(staffUsers.id, id)).returning();
    return result.length > 0;
  }

  async getAllAccountingWithOrders(): Promise<{ accounting: OrderAccounting; order: Order }[]> {
    const results = await db.select({
      accounting: orderAccounting,
      order: orders,
    }).from(orderAccounting)
      .innerJoin(orders, eq(orderAccounting.orderId, orders.id))
      .orderBy(desc(orders.createdAt));
    return results;
  }

  async getCarriers(): Promise<Carrier[]> {
    return await db.select().from(carriers).orderBy(carriers.companyName);
  }

  async getCarrier(id: string): Promise<Carrier | undefined> {
    const [carrier] = await db.select().from(carriers).where(eq(carriers.id, id));
    return carrier;
  }

  async createCarrier(data: Partial<Carrier>): Promise<Carrier> {
    const [created] = await db.insert(carriers).values(data as any).returning();
    return created;
  }

  async updateCarrier(id: string, data: Partial<Carrier>): Promise<Carrier | undefined> {
    const [updated] = await db.update(carriers).set(data).where(eq(carriers.id, id)).returning();
    return updated;
  }

  async deleteCarrier(id: string): Promise<boolean> {
    const result = await db.delete(carriers).where(eq(carriers.id, id)).returning();
    return result.length > 0;
  }

  async getCarrierRates(): Promise<CarrierRate[]> {
    return db.select().from(carrierRates).orderBy(desc(carrierRates.createdAt));
  }

  async getCarrierRatesByCarrier(carrierId: string): Promise<CarrierRate[]> {
    return db.select().from(carrierRates).where(eq(carrierRates.carrierId, carrierId));
  }

  async addCarrierRate(data: Partial<CarrierRate>): Promise<CarrierRate> {
    const [created] = await db.insert(carrierRates).values(data as any).returning();
    return created;
  }

  async updateCarrierRate(id: string, data: Partial<CarrierRate>): Promise<CarrierRate | undefined> {
    const [updated] = await db.update(carrierRates).set(data).where(eq(carrierRates.id, id)).returning();
    return updated;
  }

  async deleteCarrierRate(id: string): Promise<boolean> {
    const result = await db.delete(carrierRates).where(eq(carrierRates.id, id)).returning();
    return result.length > 0;
  }

  async getNextSequenceNumber(): Promise<string> {
    const [existing] = await db.select().from(sequenceCounter).where(eq(sequenceCounter.id, "order_sequence"));
    if (!existing) {
      const [created] = await db.insert(sequenceCounter).values({ id: "order_sequence", currentValue: 219089 }).returning();
      return created.currentValue.toString();
    }
    const [result] = await db
      .update(sequenceCounter)
      .set({ currentValue: sql`${sequenceCounter.currentValue} + 1` })
      .where(eq(sequenceCounter.id, "order_sequence"))
      .returning();
    return result.currentValue.toString();
  }

  async getLeads(): Promise<Lead[]> {
    return db.select().from(leads).orderBy(desc(leads.createdAt));
  }

  async getLead(id: string): Promise<Lead | undefined> {
    const [lead] = await db.select().from(leads).where(eq(leads.id, id));
    return lead;
  }

  async findLeadByContact(email: string, phone: string, pickupCity: string, dropoffCity: string): Promise<Lead | undefined> {
    const conditions = [];
    if (email) conditions.push(eq(leads.email, email));
    if (phone) conditions.push(eq(leads.phone, phone));
    if (conditions.length === 0) return undefined;
    const results = await db.select().from(leads).where(
      and(
        or(...conditions),
        eq(leads.pickupCity, pickupCity),
        eq(leads.dropoffCity, dropoffCity),
        isNull(leads.convertedOrderId)
      )
    ).orderBy(desc(leads.createdAt)).limit(1);
    return results[0];
  }

  async createLead(data: Partial<Lead>): Promise<Lead> {
    const leadNumber = await this.getNextSequenceNumber();
    const [created] = await db.insert(leads).values({ ...data, leadNumber } as any).returning();
    return created;
  }

  async updateLead(id: string, data: Partial<Lead>): Promise<Lead | undefined> {
    const [updated] = await db.update(leads).set({ ...data, updatedAt: new Date() }).where(eq(leads.id, id)).returning();
    return updated;
  }

  async deleteLead(id: string): Promise<boolean> {
    const result = await db.delete(leads).where(eq(leads.id, id)).returning();
    return result.length > 0;
  }

  async updateLeadKanbanStatus(id: string, status: string): Promise<Lead | undefined> {
    const [updated] = await db.update(leads).set({ kanbanStatus: status, updatedAt: new Date() }).where(eq(leads.id, id)).returning();
    return updated;
  }

  async mergeLeads(primaryId: string, secondaryId: string): Promise<Lead | undefined> {
    const primary = await this.getLead(primaryId);
    const secondary = await this.getLead(secondaryId);
    if (!primary || !secondary) return undefined;
    if (secondary.mergedIntoId || secondary.convertedOrderId) return undefined;

    await db.update(leadVehicles).set({ leadId: primaryId }).where(eq(leadVehicles.leadId, secondaryId));

    await db.update(leadActivities).set({ leadId: primaryId }).where(eq(leadActivities.leadId, secondaryId));

    await this.addLeadActivity(primaryId, {
      type: "merge",
      description: `Merged with lead #${secondary.leadNumber} (${secondary.name}) — Route: ${secondary.pickupCity || '?'} → ${secondary.dropoffCity || '?'}${secondary.phone ? ', Phone: ' + secondary.phone : ''}${secondary.email ? ', Email: ' + secondary.email : ''}${secondary.notes ? ', Notes: ' + secondary.notes : ''}`,
      createdBy: "System",
    });

    await db.update(leads).set({ mergedIntoId: primaryId, kanbanStatus: "archived", updatedAt: new Date() }).where(eq(leads.id, secondaryId));

    const notesAppend = primary.notes
      ? `${primary.notes}\n---\nMerged from #${secondary.leadNumber}: ${secondary.notes || ''}`
      : `Merged from #${secondary.leadNumber}: ${secondary.notes || ''}`;

    const [updated] = await db.update(leads).set({ notes: notesAppend, updatedAt: new Date() }).where(eq(leads.id, primaryId)).returning();
    return updated;
  }

  async getMergedLeads(primaryId: string): Promise<Lead[]> {
    return db.select().from(leads).where(eq(leads.mergedIntoId, primaryId)).orderBy(desc(leads.createdAt));
  }

  async getLeadActivities(leadId: string): Promise<LeadActivity[]> {
    return db.select().from(leadActivities).where(eq(leadActivities.leadId, leadId)).orderBy(desc(leadActivities.createdAt));
  }

  async addLeadActivity(leadId: string, data: Partial<LeadActivity>): Promise<LeadActivity> {
    const [created] = await db.insert(leadActivities).values({ ...data, leadId } as any).returning();
    return created;
  }

  async getLeadVehicles(leadId: string): Promise<LeadVehicle[]> {
    return await db.select().from(leadVehicles).where(eq(leadVehicles.leadId, leadId)).orderBy(leadVehicles.createdAt);
  }

  async addLeadVehicle(leadId: string, data: Partial<LeadVehicle>): Promise<LeadVehicle> {
    const [created] = await db.insert(leadVehicles).values({ ...data, leadId } as any).returning();
    return created;
  }

  async updateLeadVehicle(id: string, data: Partial<LeadVehicle>): Promise<LeadVehicle | undefined> {
    const [updated] = await db.update(leadVehicles).set(data).where(eq(leadVehicles.id, id)).returning();
    return updated;
  }

  async deleteLeadVehicle(id: string): Promise<boolean> {
    const result = await db.delete(leadVehicles).where(eq(leadVehicles.id, id)).returning();
    return result.length > 0;
  }

  async getOrderNotes(orderId: string): Promise<OrderNote[]> {
    return db.select().from(orderNotes).where(eq(orderNotes.orderId, orderId)).orderBy(desc(orderNotes.createdAt));
  }

  async addOrderNote(orderId: string, data: Partial<OrderNote>): Promise<OrderNote> {
    const [created] = await db.insert(orderNotes).values({ ...data, orderId } as any).returning();
    return created;
  }

  async deleteOrderNote(id: string): Promise<boolean> {
    const result = await db.delete(orderNotes).where(eq(orderNotes.id, id)).returning();
    return result.length > 0;
  }

  async getOrderTasks(orderId: string): Promise<OrderTask[]> {
    return db.select().from(orderTasks).where(eq(orderTasks.orderId, orderId)).orderBy(desc(orderTasks.createdAt));
  }

  async addOrderTask(orderId: string, data: Partial<OrderTask>): Promise<OrderTask> {
    const [created] = await db.insert(orderTasks).values({ ...data, orderId } as any).returning();
    return created;
  }

  async updateOrderTask(id: string, data: Partial<OrderTask>): Promise<OrderTask | undefined> {
    const [updated] = await db.update(orderTasks).set(data).where(eq(orderTasks.id, id)).returning();
    return updated;
  }

  async deleteOrderTask(id: string): Promise<boolean> {
    const result = await db.delete(orderTasks).where(eq(orderTasks.id, id)).returning();
    return result.length > 0;
  }

  async getTrackingEntries(): Promise<VehicleTracking[]> {
    return db.select().from(vehicleTracking).orderBy(desc(vehicleTracking.createdAt));
  }

  async getTrackingEntry(id: string): Promise<VehicleTracking | undefined> {
    const [entry] = await db.select().from(vehicleTracking).where(eq(vehicleTracking.id, id));
    return entry;
  }

  async lookupTracking(orderNumber: string, vinLast6: string): Promise<VehicleTracking | undefined> {
    const [entry] = await db.select().from(vehicleTracking).where(
      and(eq(vehicleTracking.orderNumber, orderNumber), eq(vehicleTracking.vinLast6, vinLast6.toUpperCase()))
    );
    return entry;
  }

  async createTrackingEntry(data: Partial<VehicleTracking>): Promise<VehicleTracking> {
    const [created] = await db.insert(vehicleTracking).values({
      ...data,
      vinLast6: data.vinLast6?.toUpperCase() || "",
      lastUpdateDate: new Date().toISOString().split("T")[0],
    } as any).returning();
    return created;
  }

  async updateTrackingEntry(id: string, data: Partial<VehicleTracking>): Promise<VehicleTracking | undefined> {
    const updateData: any = { ...data, lastUpdateDate: new Date().toISOString().split("T")[0] };
    if (updateData.vinLast6) updateData.vinLast6 = updateData.vinLast6.toUpperCase();
    const [updated] = await db.update(vehicleTracking).set(updateData).where(eq(vehicleTracking.id, id)).returning();
    return updated;
  }

  async deleteTrackingEntry(id: string): Promise<boolean> {
    const result = await db.delete(vehicleTracking).where(eq(vehicleTracking.id, id)).returning();
    return result.length > 0;
  }

  async getCampaigns(): Promise<Campaign[]> {
    return db.select().from(campaigns).orderBy(desc(campaigns.createdAt));
  }

  async getCampaign(id: string): Promise<Campaign | undefined> {
    const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id));
    return campaign;
  }

  async createCampaign(data: Partial<Campaign>): Promise<Campaign> {
    const [created] = await db.insert(campaigns).values(data as any).returning();
    return created;
  }

  async updateCampaign(id: string, data: Partial<Campaign>): Promise<Campaign | undefined> {
    const [updated] = await db.update(campaigns).set(data as any).where(eq(campaigns.id, id)).returning();
    return updated;
  }

  async deleteCampaign(id: string): Promise<boolean> {
    const result = await db.delete(campaigns).where(eq(campaigns.id, id)).returning();
    return result.length > 0;
  }

  async getClaims(): Promise<Claim[]> {
    return db.select().from(claims).orderBy(desc(claims.createdAt));
  }

  async getClaim(id: string): Promise<Claim | undefined> {
    const [claim] = await db.select().from(claims).where(eq(claims.id, id));
    return claim;
  }

  async createClaim(data: Partial<Claim>): Promise<Claim> {
    const [created] = await db.insert(claims).values(data as any).returning();
    return created;
  }

  async updateClaim(id: string, data: Partial<Claim>): Promise<Claim | undefined> {
    const [updated] = await db.update(claims).set(data as any).where(eq(claims.id, id)).returning();
    return updated;
  }

  async deleteClaim(id: string): Promise<boolean> {
    const result = await db.delete(claims).where(eq(claims.id, id)).returning();
    return result.length > 0;
  }

  async getDealers(): Promise<Dealer[]> {
    return db.select().from(dealers).orderBy(desc(dealers.createdAt));
  }

  async getDealer(id: string): Promise<Dealer | undefined> {
    const [dealer] = await db.select().from(dealers).where(eq(dealers.id, id));
    return dealer;
  }

  async createDealer(data: Partial<Dealer>): Promise<Dealer> {
    const [created] = await db.insert(dealers).values(data as any).returning();
    return created;
  }

  async updateDealer(id: string, data: Partial<Dealer>): Promise<Dealer | undefined> {
    const [updated] = await db.update(dealers).set(data as any).where(eq(dealers.id, id)).returning();
    return updated;
  }

  async deleteDealer(id: string): Promise<boolean> {
    await db.delete(dealerActivities).where(eq(dealerActivities.dealerId, id));
    await db.delete(dealerRooftops).where(eq(dealerRooftops.dealerId, id));
    await db.delete(dealerOrders).where(eq(dealerOrders.dealerId, id));
    const result = await db.delete(dealers).where(eq(dealers.id, id)).returning();
    return result.length > 0;
  }

  async getDealerActivities(dealerId: string): Promise<DealerActivity[]> {
    return db.select().from(dealerActivities).where(eq(dealerActivities.dealerId, dealerId)).orderBy(desc(dealerActivities.createdAt));
  }

  async addDealerActivity(dealerId: string, data: Partial<DealerActivity>): Promise<DealerActivity> {
    const [created] = await db.insert(dealerActivities).values({ ...data, dealerId } as any).returning();
    return created;
  }

  async getDealerRooftops(dealerId: string): Promise<DealerRooftop[]> {
    return db.select().from(dealerRooftops).where(eq(dealerRooftops.dealerId, dealerId)).orderBy(dealerRooftops.createdAt);
  }

  async addDealerRooftop(dealerId: string, data: Partial<DealerRooftop>): Promise<DealerRooftop> {
    const [created] = await db.insert(dealerRooftops).values({ ...data, dealerId } as any).returning();
    return created;
  }

  async updateDealerRooftop(id: string, data: Partial<DealerRooftop>): Promise<DealerRooftop | undefined> {
    const [updated] = await db.update(dealerRooftops).set(data as any).where(eq(dealerRooftops.id, id)).returning();
    return updated;
  }

  async deleteDealerRooftop(id: string): Promise<boolean> {
    const result = await db.delete(dealerRooftops).where(eq(dealerRooftops.id, id)).returning();
    return result.length > 0;
  }

  async getDealerOrders(dealerId: string): Promise<DealerOrder[]> {
    return db.select().from(dealerOrders).where(eq(dealerOrders.dealerId, dealerId)).orderBy(desc(dealerOrders.createdAt));
  }

  async getAllDealerOrders(): Promise<DealerOrder[]> {
    return db.select().from(dealerOrders).orderBy(desc(dealerOrders.createdAt));
  }

  async addDealerOrder(dealerId: string, data: Partial<DealerOrder>): Promise<DealerOrder> {
    const [created] = await db.insert(dealerOrders).values({ ...data, dealerId } as any).returning();
    return created;
  }

  async updateDealerOrder(id: string, data: Partial<DealerOrder>): Promise<DealerOrder | undefined> {
    const [updated] = await db.update(dealerOrders).set(data as any).where(eq(dealerOrders.id, id)).returning();
    return updated;
  }

  async deleteDealerOrder(id: string): Promise<boolean> {
    const result = await db.delete(dealerOrders).where(eq(dealerOrders.id, id)).returning();
    return result.length > 0;
  }

  async getDialpadCallLogs(leadId: string, phone?: string): Promise<any[]> {
    if (phone) {
      const normalized = phone.replace(/\D/g, "").slice(-10);
      if (normalized && normalized.length >= 10) {
        return db.select().from(dialpadCallLogs).where(
          or(
            eq(dialpadCallLogs.leadId, leadId),
            sql`RIGHT(REGEXP_REPLACE(${dialpadCallLogs.externalNumber}, '[^0-9]', '', 'g'), 10) = ${normalized}`
          )
        ).orderBy(desc(dialpadCallLogs.createdAt));
      }
    }
    return db.select().from(dialpadCallLogs).where(eq(dialpadCallLogs.leadId, leadId)).orderBy(desc(dialpadCallLogs.createdAt));
  }

  async addDialpadCallLog(data: any): Promise<any> {
    const [created] = await db.insert(dialpadCallLogs).values(data).returning();
    return created;
  }

  async updateDialpadCallLogNotes(id: string, notes: string): Promise<any> {
    const [updated] = await db.update(dialpadCallLogs).set({ notes }).where(eq(dialpadCallLogs.id, id)).returning();
    return updated;
  }

  async findLeadByPhone(phone: string): Promise<Lead | undefined> {
    const normalized = phone.replace(/\D/g, "").slice(-10);
    if (!normalized || normalized.length < 10) return undefined;
    const result = await db.select().from(leads).where(
      sql`RIGHT(REGEXP_REPLACE(${leads.phone}, '[^0-9]', '', 'g'), 10) = ${normalized}`
    );
    return result[0];
  }

  async findDialpadCallLogByCallId(callId: number): Promise<any | undefined> {
    const result = await db.select().from(dialpadCallLogs).where(eq(dialpadCallLogs.dialpadCallId, callId));
    return result[0];
  }

  async getTerminals(): Promise<Terminal[]> {
    return db.select().from(terminals).orderBy(desc(terminals.createdAt));
  }

  async getTerminal(id: string): Promise<Terminal | undefined> {
    const [terminal] = await db.select().from(terminals).where(eq(terminals.id, id));
    return terminal;
  }

  async createTerminal(data: Partial<Terminal>): Promise<Terminal> {
    const [created] = await db.insert(terminals).values(data as any).returning();
    return created;
  }

  async updateTerminal(id: string, data: Partial<Terminal>): Promise<Terminal | undefined> {
    const [updated] = await db.update(terminals).set(data as any).where(eq(terminals.id, id)).returning();
    return updated;
  }

  async deleteTerminal(id: string): Promise<boolean> {
    const result = await db.delete(terminals).where(eq(terminals.id, id)).returning();
    return result.length > 0;
  }

  async getDealerActivityEvents(dealerId: string, limit = 100): Promise<DealerActivityEvent[]> {
    return db.select().from(dealerActivityEvents)
      .where(eq(dealerActivityEvents.dealerId, dealerId))
      .orderBy(desc(dealerActivityEvents.createdAt))
      .limit(limit);
  }

  async getDealerActivityEventsByStatus(status: string, limit = 100): Promise<DealerActivityEvent[]> {
    return db.select().from(dealerActivityEvents)
      .where(eq(dealerActivityEvents.crmSyncStatus, status))
      .orderBy(desc(dealerActivityEvents.createdAt))
      .limit(limit);
  }

  async getCrmSyncLogs(dealerId?: string, limit = 100): Promise<CrmSyncLog[]> {
    if (dealerId) {
      return db.select().from(crmSyncLogs)
        .where(eq(crmSyncLogs.dealerId, dealerId))
        .orderBy(desc(crmSyncLogs.createdAt))
        .limit(limit);
    }
    return db.select().from(crmSyncLogs)
      .orderBy(desc(crmSyncLogs.createdAt))
      .limit(limit);
  }

  async getDealerLoginSessions(dealerId: string, limit = 100): Promise<DealerLoginSession[]> {
    return db.select().from(dealerLoginSessions)
      .where(eq(dealerLoginSessions.dealerId, dealerId))
      .orderBy(desc(dealerLoginSessions.loggedInAt))
      .limit(limit);
  }

  async getCrmSyncStats(): Promise<{ pending: number; synced: number; failed: number }> {
    const result = await db.execute(sql`
      SELECT
        COUNT(*) FILTER (WHERE crm_sync_status = 'pending') as pending,
        COUNT(*) FILTER (WHERE crm_sync_status = 'synced') as synced,
        COUNT(*) FILTER (WHERE crm_sync_status = 'failed') as failed
      FROM dealer_activity_events
    `);
    const row = result.rows[0] as any;
    return {
      pending: parseInt(row.pending || "0"),
      synced: parseInt(row.synced || "0"),
      failed: parseInt(row.failed || "0"),
    };
  }
}

export const storage = new DatabaseStorage();
