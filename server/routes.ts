import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertOrderSchema, insertQuoteSchema, insertManualOrderSchema, updateOrderDetailsSchema, upsertAccountingSchema, insertCarrierCostSchema, insertServiceCostSchema, insertShipmentLegSchema, updateShipmentLegSchema, loginSchema, insertStaffUserSchema, insertCarrierSchema, updateCarrierSchema, insertOrderVehicleSchema, updateOrderVehicleSchema, insertCarrierRateSchema, updateCarrierRateSchema, insertLeadSchema, updateLeadSchema, insertCampaignSchema, updateCampaignSchema, insertClaimSchema, updateClaimSchema, insertDealerSchema, updateDealerSchema, insertDealerActivitySchema, insertDealerRooftopSchema, insertDealerOrderSchema, updateDealerOrderSchema, type Permission } from "@shared/schema";
import { generateContractPDF, uploadDocumentToSignNow, addSignatureFields, createEmbeddedInvite, getDocumentStatus, downloadSignedDocument } from "./signnow";
import { getAuthorizationUrl, exchangeCodeForTokens, isConnected, getAccountId, findOrCreateClient, createInvoice, getInvoice, getInvoicePdf, listInvoicesByNumber, sendInvoiceByEmail, deleteInvoice, generateOAuthState, disconnect as freshbooksDisconnect, type InvoiceLineItem } from "./freshbooks";
import { setupDialpadWebhook, getDialpadUsers, findDialpadUserName, fetchHistoricalCalls, sendDialpadSms } from "./dialpad";
import { decodeVehicleLength, assessFit } from "./vehicleDimensions";
import { db } from "./db";
import { dialpadCallLogs, leadActivities } from "@shared/schema";
import { gte, eq, and } from "drizzle-orm";

async function hasPermission(req: Request, permission: Permission): Promise<boolean> {
  const userId = (req.session as any)?.staffUserId;
  if (!userId) return false;
  const user = await storage.getStaffUser(userId);
  if (!user || !user.active) return false;
  return (user.permissions || []).includes(permission);
}
import { getUncachableResendClient } from "./email";
import { verifyPassword, hashPassword } from "./auth";
import multer from "multer";
import path from "path";
import fs from "fs";
import { addSSEClient, broadcast } from "./sse";
import { eventTracker } from "./eventTracker";
import { crmService } from "./crmService";
import { 
  calculatePrice,
  findCityHub,
  findRoute,
  hubLocations, 
  getAllHubs, 
  getHubProvince,
  isOnRoute,
  OFF_ROUTE_RATE_PER_KM,
  OFF_ROUTE_MAX,
  provinceTaxRates,
  findHubToHubRate,
  type Hub,
  type Province
} from "@shared/pricing-data";
import { getUncachableStripeClient, getStripePublishableKey } from "./stripeClient";
import { Pool } from "pg";
import { z } from "zod";
import { Configuration, PlaidApi, PlaidEnvironments, Products, CountryCode } from "plaid";

const compliancePool = new Pool({ connectionString: process.env.DATABASE_URL });

const plaidConfig = new Configuration({
  basePath: PlaidEnvironments[(process.env.PLAID_ENV as keyof typeof PlaidEnvironments) || "sandbox"],
  baseOptions: {
    headers: {
      "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID,
      "PLAID-SECRET": process.env.PLAID_SECRET,
    },
  },
});
const plaidClient = new PlaidApi(plaidConfig);

interface DistanceResult {
  distanceKm: number;
  hub: Hub;
}

async function calculateDistanceToHub(city: string, hub: Hub): Promise<number | null> {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) return null;
  
  const hubCity = hubLocations[hub].city;
  const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(city + ", Canada")}&destinations=${encodeURIComponent(hubCity + ", Canada")}&units=metric&key=${apiKey}`;
  
  try {
    const response = await fetch(url);
    const data = await response.json();
    
    if (data.status !== "OK" || !data.rows?.[0]?.elements?.[0]) return null;
    
    const element = data.rows[0].elements[0];
    if (element.status !== "OK") return null;
    
    return Math.round(element.distance.value / 1000);
  } catch (error) {
    console.error("Error calculating distance to hub:", error);
    return null;
  }
}

async function findNearestHub(city: string): Promise<DistanceResult | null> {
  const hubs = getAllHubs();
  let nearestHub: Hub | null = null;
  let minDistance = Infinity;
  
  for (const hub of hubs) {
    const distance = await calculateDistanceToHub(city, hub);
    if (distance !== null && distance < minDistance) {
      minDistance = distance;
      nearestHub = hub;
    }
  }
  
  if (!nearestHub) return null;
  
  return { distanceKm: minDistance, hub: nearestHub };
}

function extractProvinceFromCity(cityString: string): Province | null {
  const provinceMap: Record<string, Province> = {
    'on': 'ON', 'ontario': 'ON',
    'qc': 'QC', 'quebec': 'QC',
    'bc': 'BC', 'british columbia': 'BC',
    'ab': 'AB', 'alberta': 'AB',
    'sk': 'SK', 'saskatchewan': 'SK',
    'mb': 'MB', 'manitoba': 'MB',
    'ns': 'NS', 'nova scotia': 'NS',
    'nb': 'NB', 'new brunswick': 'NB',
    'pe': 'PE', 'pei': 'PE', 'prince edward island': 'PE',
    'nl': 'NL', 'newfoundland': 'NL', 'newfoundland and labrador': 'NL',
  };
  
  const lowerCity = cityString.toLowerCase();
  for (const [key, province] of Object.entries(provinceMap)) {
    if (lowerCity.includes(key)) {
      return province;
    }
  }
  return null;
}

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {
  try {
    const { Pool } = await import("pg");
    const migrationPool = new Pool({ connectionString: process.env.DATABASE_URL });
    await migrationPool.query(`
      CREATE TABLE IF NOT EXISTS support_tickets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        dealer_id TEXT,
        order_id TEXT,
        order_number TEXT,
        subject TEXT,
        status TEXT DEFAULT 'open',
        priority TEXT DEFAULT 'normal',
        assigned_to TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await migrationPool.query(`
      CREATE TABLE IF NOT EXISTS support_messages (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        ticket_id UUID,
        sender_type TEXT DEFAULT 'dealer',
        sender_name TEXT,
        message TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log("Support tables migration: OK");
    migrationPool.end();
  } catch (e: any) {
    console.error("Support tables migration error:", e.message);
  }

  app.get("/api/events", (req, res) => {
    addSSEClient(res);
  });

  app.post("/api/orders", async (req, res) => {
    try {
      const parsed = insertOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error });
      }
      
      const order = await storage.createOrder(parsed.data);

      try {
        const existingLead = await storage.findLeadByContact(
          parsed.data.email || "",
          parsed.data.phone || "",
          parsed.data.pickupCity || "",
          parsed.data.dropoffCity || ""
        );
        if (existingLead) {
          await storage.updateLead(existingLead.id, {
            convertedOrderId: order.id,
            kanbanStatus: "booked",
          } as any);
          await storage.updateOrderDetails(order.id, { convertedLeadId: existingLead.id } as any);
          try {
            await storage.addLeadActivity(existingLead.id, {
              type: "converted",
              description: `Booked via website → Order #${order.orderNumber}`,
              createdBy: "System",
            });
          } catch {}
        } else {
          await storage.createLead({
            name: parsed.data.name,
            email: parsed.data.email,
            phone: parsed.data.phone,
            pickupCity: parsed.data.pickupCity,
            dropoffCity: parsed.data.dropoffCity,
            vehicleType: parsed.data.vehicleType,
            quotedPrice: parsed.data.total,
            source: "Website",
            kanbanStatus: "booked",
            convertedOrderId: order.id,
            notes: `Auto-created from order #${order.orderNumber}`,
          } as any);
        }
      } catch (leadErr) {
        console.error("Failed to update/create lead from order:", leadErr);
      }

      // Send email notification to sales
      try {
        const { client, fromEmail } = await getUncachableResendClient();
        console.log("Sending emails with from address:", fromEmail);
        
        // Notification to sales@nitroautotransport.com (formatted for Zapier parsing)
        const shipDate = order.shipDate ? new Date(order.shipDate).toLocaleDateString('en-CA') : 'TBD';
        const salesResult = await client.emails.send({
          from: fromEmail,
          to: "sales@nitroautotransport.com",
          subject: `New Order #${order.orderNumber}: ${order.pickupCity} to ${order.dropoffCity}`,
          text: `Customer Name: ${order.name}
Email: ${order.email}
Phone: ${order.phone}
Vehicle: ${order.year} ${order.make} ${order.model}
VIN: ${order.vin}
Pickup Address: ${order.pickupAddress}
Pickup Date: ${shipDate}
Pickup Contact Name: ${order.pickupContact}
Pickup Contact Number: ${order.pickupContactPhone}
Drop Off Address: ${order.dropoffAddress}
Drop Off Contact Name: ${order.dropoffContact}
Drop Off Contact Number: ${order.dropoffContactPhone}
Order Number: ${order.orderNumber}
Total Rate: $${order.subtotal}
Tax: $${order.taxAmount}
Processing Fee: $${order.processingFee}
Total: $${order.total}`,
          html: `
            <h1>New Transport Order Received</h1>
            <p><strong>Customer Name:</strong> ${order.name}</p>
            <p><strong>Email:</strong> ${order.email}</p>
            <p><strong>Phone:</strong> ${order.phone}</p>
            <p><strong>Vehicle:</strong> ${order.year} ${order.make} ${order.model}</p>
            <p><strong>VIN:</strong> ${order.vin}</p>
            <p><strong>Pickup Address:</strong> ${order.pickupAddress}</p>
            <p><strong>Pickup Date:</strong> ${shipDate}</p>
            <p><strong>Pickup Contact Name:</strong> ${order.pickupContact}</p>
            <p><strong>Pickup Contact Number:</strong> ${order.pickupContactPhone}</p>
            <p><strong>Drop Off Address:</strong> ${order.dropoffAddress}</p>
            <p><strong>Drop Off Contact Name:</strong> ${order.dropoffContact}</p>
            <p><strong>Drop Off Contact Number:</strong> ${order.dropoffContactPhone}</p>
            <hr/>
            <p><strong>Order Number:</strong> ${order.orderNumber}</p>
            <p><strong>Total Rate:</strong> $${order.subtotal}</p>
            <p><strong>Tax:</strong> $${order.taxAmount}</p>
            <p><strong>Processing Fee:</strong> $${order.processingFee}</p>
            <p><strong>Total:</strong> $${order.total}</p>
          `
        });
        console.log("Sales email result:", JSON.stringify(salesResult));

        // Confirmation to the customer
        const customerResult = await client.emails.send({
          from: fromEmail,
          to: order.email,
          subject: `Order Confirmation: Your vehicle shipment with Nitro Auto Transport`,
          html: `
            <h1>Thank you for your order, ${order.name}!</h1>
            <p>We've received your shipment request from ${order.pickupCity} to ${order.dropoffCity}.</p>
            <p><strong>Order ID:</strong> #${order.id}</p>
            <p><strong>Vehicle:</strong> ${order.year} ${order.make} ${order.model}</p>
            <p><strong>Route:</strong> ${order.pickupCity} → ${order.dropoffCity}</p>
            <p><strong>What happens next?</strong></p>
            <ul>
              <li>An agreement and invoice will be sent to this email address shortly.</li>
              <li>Once signed and paid, our dispatch team will assign your shipment to a carrier.</li>
            </ul>
            <p>If you have any questions, please reply to this email or call us.</p>
          `
        });
        console.log("Customer email result:", JSON.stringify(customerResult));
      } catch (emailError: any) {
        console.error("Failed to send notification email:", emailError?.message || emailError);
        // We don't fail the request if email fails, but we log it
      }

      broadcast("orders-updated");
      broadcast("leads-updated");
      res.json(order);
    } catch (error) {
      console.error("Order submission error:", error);
      res.status(500).json({ error: "Failed to create order" });
    }
  });

  app.post("/api/orders/manual", async (req, res) => {
    try {
      const parsed = insertManualOrderSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error });
      }

      const orderNumber = await storage.getNextSequenceNumber();
      const order = await storage.createManualOrder({
        ...parsed.data,
        orderNumber,
      });

      broadcast("orders-updated");
      res.json(order);
    } catch (error) {
      console.error("Manual order creation error:", error);
      res.status(500).json({ error: "Failed to create manual order" });
    }
  });

  app.get("/api/orders", async (_req, res) => {
    try {
      const orders = await storage.getOrders();
      res.json(orders);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch orders" });
    }
  });

  app.get("/api/orders/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });
      res.json(order);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch order" });
    }
  });

  app.get("/api/quotes-no-sale", async (_req, res) => {
    try {
      const quotes = await storage.getQuotesNoSale();
      res.json(quotes);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch quotes" });
    }
  });

  app.post("/api/quotes", async (req, res) => {
    try {
      const parsed = insertQuoteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error });
      }
      
      const quote = await storage.createQuote({
        ...parsed.data,
        isQuoteOnly: true,
      });

      try {
        await storage.createLead({
          name: parsed.data.name,
          email: parsed.data.email,
          phone: parsed.data.phone,
          pickupCity: parsed.data.pickupCity,
          dropoffCity: parsed.data.dropoffCity,
          vehicleType: parsed.data.vehicleType,
          subtotal: parsed.data.subtotal,
          taxAmount: parsed.data.taxAmount,
          processingFee: parsed.data.processingFee,
          quotedPrice: parsed.data.total,
          source: "Website",
          kanbanStatus: "not_contacted",
          notes: `Auto-created from quote #${quote.orderNumber}`,
        });
      } catch (leadErr) {
        console.error("Failed to auto-create lead from quote:", leadErr);
      }

      try {
        const { client, fromEmail } = await getUncachableResendClient();
        const shipDate = quote.shipDate ? new Date(quote.shipDate).toLocaleDateString('en-CA') : 'TBD';
        await client.emails.send({
          from: fromEmail,
          to: "sales@nitroautotransport.com",
          subject: `New Quote #${quote.orderNumber}: ${quote.pickupCity} to ${quote.dropoffCity}`,
          text: `Customer Name: ${quote.name}
Email: ${quote.email}
Phone: ${quote.phone}
Vehicle Type: ${quote.vehicleType}
Pickup City: ${quote.pickupCity}
Delivery City: ${quote.dropoffCity}
Preferred Ship Date: ${shipDate}
Quote Number: ${quote.orderNumber}
Subtotal: $${quote.subtotal}
Tax: $${quote.taxAmount}
Processing Fee: $${quote.processingFee}
Total: $${quote.total}`,
          html: `
            <h1 style="color:#4a6d12;">New Quote Received</h1>
            <table style="border-collapse:collapse;width:100%;max-width:500px;">
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Customer</td><td style="padding:8px;border-bottom:1px solid #eee;">${quote.name}</td></tr>
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Email</td><td style="padding:8px;border-bottom:1px solid #eee;">${quote.email}</td></tr>
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Phone</td><td style="padding:8px;border-bottom:1px solid #eee;">${quote.phone}</td></tr>
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Vehicle Type</td><td style="padding:8px;border-bottom:1px solid #eee;">${quote.vehicleType}</td></tr>
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Route</td><td style="padding:8px;border-bottom:1px solid #eee;">${quote.pickupCity} → ${quote.dropoffCity}</td></tr>
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Ship Date</td><td style="padding:8px;border-bottom:1px solid #eee;">${shipDate}</td></tr>
              <tr><td style="padding:8px;border-bottom:1px solid #eee;font-weight:bold;">Quote #</td><td style="padding:8px;border-bottom:1px solid #eee;">${quote.orderNumber}</td></tr>
            </table>
            <div style="margin-top:16px;padding:12px;background:#f0f9e8;border-radius:8px;">
              <p style="margin:4px 0;"><strong>Subtotal:</strong> $${quote.subtotal}</p>
              <p style="margin:4px 0;"><strong>Tax:</strong> $${quote.taxAmount}</p>
              <p style="margin:4px 0;"><strong>Processing Fee:</strong> $${quote.processingFee}</p>
              <p style="margin:4px 0;font-size:18px;"><strong>Total: $${quote.total}</strong></p>
            </div>
          `
        });
        console.log("Quote notification email sent for #" + quote.orderNumber);
      } catch (emailError: any) {
        console.error("Failed to send quote notification email:", emailError?.message || emailError);
      }

      res.json(quote);
    } catch (error) {
      console.error("Quote submission error:", error);
      res.status(500).json({ error: "Failed to save quote" });
    }
  });

  app.patch("/api/orders/:id/status", async (req, res) => {
    try {
      const { id } = req.params;
      const { status } = req.body;
      
      if (!status) {
        return res.status(400).json({ error: "Status is required" });
      }
      
      let order = await storage.updateOrderStatus(id, status);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      if (status === "quote" && (order.disqualifyReason || order.isDisqualified || order.movedToLeads)) {
        await storage.updateOrderFlags(id, { disqualifyReason: null, isDisqualified: false, movedToLeads: false });
        order = { ...order, disqualifyReason: null, isDisqualified: false, movedToLeads: false };
      }

      if (status === "dispatched" && !order.dispatchStage) {
        order = (await storage.updateOrderDispatchStage(id, "needs_dispatch", { dispatchedAt: new Date() })) || order;
      }

      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: id });
      res.json(order);
    } catch (error) {
      res.status(500).json({ error: "Failed to update order status" });
    }
  });

  app.patch("/api/orders/:id/flags", async (req, res) => {
    try {
      const { id } = req.params;
      const { depositReceived, contractSigned } = req.body;
      
      const order = await storage.updateOrderFlags(id, { depositReceived, contractSigned });
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }
      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: id });
      res.json(order);
    } catch (error) {
      res.status(500).json({ error: "Failed to update order flags" });
    }
  });

  app.post("/api/orders/:id/disqualify", async (req, res) => {
    try {
      const { id } = req.params;
      const { reason, password } = req.body;
      
      if (!reason) {
        return res.status(400).json({ error: "Disqualification reason is required" });
      }

      const order = await storage.getOrder(id);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }

      if (order.status === "delivered") {
        if (password !== "NAT2026!") {
          return res.status(403).json({ error: "Invalid password for disqualifying delivered orders" });
        }
      }
      
      const updated = await storage.disqualifyOrder(id, reason);
      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: id });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to disqualify order" });
    }
  });

  app.get("/api/orders/search", async (req, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== "string") {
        return res.status(400).json({ error: "Search query is required" });
      }
      const orders = await storage.searchOrders(q);
      res.json(orders);
    } catch (error) {
      res.status(500).json({ error: "Failed to search orders" });
    }
  });

  app.delete("/api/orders/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const { password } = req.body;
      
      if (password !== "NAT2026!") {
        return res.status(403).json({ error: "Invalid admin password" });
      }
      
      const deleted = await storage.deleteOrder(id);
      if (!deleted) {
        return res.status(404).json({ error: "Order not found" });
      }
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error: any) {
      console.error("Failed to delete order:", error?.message || error);
      res.status(500).json({ error: "Failed to delete order: " + (error?.message || "Unknown error") });
    }
  });

  app.patch("/api/orders/:id/details", async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = updateOrderDetailsSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error });
      }

      const order = await storage.updateOrderDetails(id, parsed.data);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }
      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: id });
      res.json(order);
    } catch (error) {
      console.error("Update order details error:", error);
      res.status(500).json({ error: "Failed to update order details" });
    }
  });

  app.patch("/api/orders/:id/price", async (req, res) => {
    try {
      const { id } = req.params;
      const { subtotal, taxAmount, processingFee, total } = req.body;
      
      if (!subtotal || !total) {
        return res.status(400).json({ error: "Price details are required" });
      }
      
      const order = await storage.updateOrderPrice(id, subtotal, taxAmount, processingFee, total);
      if (!order) {
        return res.status(404).json({ error: "Order not found" });
      }
      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: id });
      res.json(order);
    } catch (error) {
      res.status(500).json({ error: "Failed to update order price" });
    }
  });

  app.get("/api/google-maps-key", (_req, res) => {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) {
      return res.status(500).json({ error: "Google Maps API key not configured" });
    }
    res.json({ apiKey });
  });

  app.post("/api/calculate-distance", async (req, res) => {
    try {
      const { origin, destination } = req.body;
      if (!origin || !destination) {
        return res.status(400).json({ error: "Origin and destination are required" });
      }

      const apiKey = process.env.GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "Google Maps API key not configured" });
      }

      const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(origin + ", Canada")}&destinations=${encodeURIComponent(destination + ", Canada")}&units=metric&key=${apiKey}`;
      
      const response = await fetch(url);
      const data = await response.json();

      if (data.status !== "OK" || !data.rows?.[0]?.elements?.[0]) {
        return res.status(400).json({ error: "Could not calculate distance" });
      }

      const element = data.rows[0].elements[0];
      if (element.status !== "OK") {
        return res.status(400).json({ error: "Route not found" });
      }

      const distanceKm = element.distance.value / 1000;
      const durationMinutes = element.duration.value / 60;

      res.json({
        distanceKm: Math.round(distanceKm),
        durationMinutes: Math.round(durationMinutes),
        distanceText: element.distance.text,
        durationText: element.duration.text,
      });
    } catch (error) {
      console.error("Distance calculation error:", error);
      res.status(500).json({ error: "Failed to calculate distance" });
    }
  });

  // Hub-based pricing calculation endpoint with distance-based fallback
  app.post("/api/calculate-price", async (req, res) => {
    try {
      const { pickupCity, dropoffCity, vehicleType, pickupProvince, dropoffProvince } = req.body;
      
      if (!pickupCity || !dropoffCity) {
        return res.status(400).json({ error: "Pickup and dropoff cities are required" });
      }

      // First check if we have a direct route for these cities
      const route = findRoute(pickupCity, dropoffCity);
      
      if (route) {
        // Calculate price using the route-based system
        const pricing = calculatePrice(
          pickupCity,
          dropoffCity,
          vehicleType || "Sedan"
        );
        
        if (pricing) {
          return res.json({
            supported: true,
            pricing: {
              pickupHub: pricing.pickupHub,
              dropoffHub: pricing.dropoffHub,
              dropoffProvince: pricing.dropoffProvince,
              pickupSurcharge: pricing.pickupSurcharge,
              dropoffSurcharge: pricing.dropoffSurcharge,
              baseRate: pricing.baseRate,
              vehicleSurcharge: pricing.vehicleSurcharge,
              subtotal: pricing.subtotal,
              taxRate: pricing.taxRate,
              taxName: pricing.taxName,
              tax: pricing.tax,
              processingFee: pricing.processingFee,
              total: pricing.total,
              pickupCity: pricing.pickupCity,
              dropoffCity: pricing.dropoffCity,
              isFreePickup: pricing.isFreePickup,
              isFreeDropoff: pricing.isFreeDropoff,
            }
          });
        }
      }

      // Fallback: Use distance-based pricing for unlisted cities
      console.log(`Using distance-based fallback for: ${pickupCity} to ${dropoffCity}`);
      
      const pickupCityHub = findCityHub(pickupCity);
      const dropoffCityHub = findCityHub(dropoffCity);
      
      let pickupHub: Hub;
      let dropoffHub: Hub;
      let pickupSurcharge = 0;
      let dropoffSurcharge = 0;
      let pickupProv: Province;
      let dropoffProv: Province;
      let pickupDistanceKm = 0;
      let dropoffDistanceKm = 0;
      
      // Determine pickup hub
      if (pickupCityHub) {
        pickupHub = pickupCityHub.hub;
        pickupProv = pickupCityHub.province;
      } else {
        const nearestPickupHub = await findNearestHub(pickupCity);
        if (!nearestPickupHub) {
          return res.status(400).json({ 
            error: "Unable to calculate distance for pickup city. Please contact us for a custom quote.",
            supported: false
          });
        }
        pickupHub = nearestPickupHub.hub;
        pickupDistanceKm = nearestPickupHub.distanceKm;
        pickupProv = (pickupProvince as Province) || extractProvinceFromCity(pickupCity) || getHubProvince(pickupHub);
        // Calculate pickup surcharge at $5/km, max $1400
        pickupSurcharge = Math.min(pickupDistanceKm * OFF_ROUTE_RATE_PER_KM, OFF_ROUTE_MAX);
      }
      
      // Determine dropoff hub
      if (dropoffCityHub) {
        dropoffHub = dropoffCityHub.hub;
        dropoffProv = dropoffCityHub.province;
      } else {
        const nearestDropoffHub = await findNearestHub(dropoffCity);
        if (!nearestDropoffHub) {
          return res.status(400).json({ 
            error: "Unable to calculate distance for dropoff city. Please contact us for a custom quote.",
            supported: false
          });
        }
        dropoffHub = nearestDropoffHub.hub;
        dropoffDistanceKm = nearestDropoffHub.distanceKm;
        dropoffProv = (dropoffProvince as Province) || extractProvinceFromCity(dropoffCity) || getHubProvince(dropoffHub);
        // Calculate dropoff surcharge at $5/km, max $1400
        dropoffSurcharge = Math.min(dropoffDistanceKm * OFF_ROUTE_RATE_PER_KM, OFF_ROUTE_MAX);
      }
      
      // Get hub-to-hub rate
      const hubRate = findHubToHubRate(pickupHub, dropoffHub);
      if (hubRate === null) {
        return res.status(400).json({ 
          error: "Unable to calculate route between these locations. Please contact us for a custom quote.",
          supported: false
        });
      }
      
      // Vehicle surcharge
      let vehicleSurcharge = 0;
      const vehicleLower = (vehicleType || "sedan").toLowerCase();
      if (vehicleLower.includes('pickup') || vehicleLower.includes('large suv')) {
        vehicleSurcharge = 300;
      } else if (vehicleLower.includes('van') || vehicleLower.includes('large truck')) {
        vehicleSurcharge = 400;
      }
      
      const baseRate = hubRate;
      const subtotal = baseRate + pickupSurcharge + dropoffSurcharge + vehicleSurcharge;
      
      // Use destination province tax rate
      const destinationTax = provinceTaxRates[dropoffProv] || provinceTaxRates['ON'];
      const taxRate = destinationTax.rate;
      const taxName = destinationTax.name;
      const tax = subtotal * taxRate;
      
      const processingFeeRate = 0.035;
      const processingFee = (subtotal + tax) * processingFeeRate;
      const total = subtotal + tax + processingFee;

      res.json({
        supported: true,
        usedDistanceFallback: !pickupCityHub || !dropoffCityHub,
        pricing: {
          pickupHub,
          dropoffHub,
          dropoffProvince: dropoffProv,
          pickupSurcharge,
          dropoffSurcharge,
          pickupDistanceKm: pickupCityHub ? 0 : pickupDistanceKm,
          dropoffDistanceKm: dropoffCityHub ? 0 : dropoffDistanceKm,
          baseRate,
          vehicleSurcharge,
          subtotal,
          taxRate,
          taxName,
          tax,
          processingFee,
          total,
          pickupCity,
          dropoffCity,
          isFreePickup: !!pickupCityHub,
          isFreeDropoff: !!dropoffCityHub,
        }
      });
    } catch (error) {
      console.error("Price calculation error:", error);
      res.status(500).json({ error: "Failed to calculate price" });
    }
  });

  // Check if a city is supported for pricing
  app.get("/api/check-city", (req, res) => {
    try {
      const { city } = req.query;
      
      if (!city || typeof city !== "string") {
        return res.status(400).json({ error: "City name is required" });
      }

      const cityHub = findCityHub(city);
      
      if (cityHub) {
        res.json({
          supported: true,
          city: cityHub.city,
          hub: cityHub.hub,
          province: cityHub.province,
        });
      } else {
        res.json({
          supported: false,
          message: "City not found in our service area. Distance-based pricing will be applied."
        });
      }
    } catch (error) {
      console.error("City check error:", error);
      res.status(500).json({ error: "Failed to check city" });
    }
  });

  // Google Places Autocomplete - server-side proxy for geo search
  app.get("/api/places-autocomplete", async (req, res) => {
    try {
      const { input } = req.query;
      
      if (!input || typeof input !== "string") {
        return res.status(400).json({ error: "Search input is required" });
      }

      const apiKey = process.env.GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "Google Maps API key not configured" });
      }

      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(input)}&types=(cities)&components=country:ca&key=${apiKey}`;
      
      const response = await fetch(url);
      const data = await response.json();

      if (data.status !== "OK" && data.status !== "ZERO_RESULTS") {
        console.error("Places API error:", data.status, data.error_message);
        return res.status(400).json({ error: "Failed to search places" });
      }

      const predictions = (data.predictions || []).map((p: any) => ({
        placeId: p.place_id,
        description: p.description,
        mainText: p.structured_formatting?.main_text || p.description,
        secondaryText: p.structured_formatting?.secondary_text || "",
      }));

      res.json({ predictions });
    } catch (error) {
      console.error("Places autocomplete error:", error);
      res.status(500).json({ error: "Failed to search places" });
    }
  });

  // Get place details (coordinates) from place ID
  app.get("/api/place-details", async (req, res) => {
    try {
      const { placeId } = req.query;
      
      if (!placeId || typeof placeId !== "string") {
        return res.status(400).json({ error: "Place ID is required" });
      }

      const apiKey = process.env.GOOGLE_MAPS_API_KEY;
      if (!apiKey) {
        return res.status(500).json({ error: "Google Maps API key not configured" });
      }

      const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${encodeURIComponent(placeId)}&fields=formatted_address,geometry,address_components&key=${apiKey}`;
      
      const response = await fetch(url);
      const data = await response.json();

      if (data.status !== "OK") {
        console.error("Place details error:", data.status, data.error_message);
        return res.status(400).json({ error: "Failed to get place details" });
      }

      const result = data.result;
      const addressComponents = result.address_components || [];
      
      let city = "";
      let province = "";
      let country = "";
      
      for (const component of addressComponents) {
        if (component.types.includes("locality")) {
          city = component.long_name;
        }
        if (component.types.includes("administrative_area_level_1")) {
          province = component.short_name;
        }
        if (component.types.includes("country")) {
          country = component.short_name;
        }
      }

      res.json({
        formattedAddress: result.formatted_address,
        city,
        province,
        country,
        location: result.geometry?.location || null,
      });
    } catch (error) {
      console.error("Place details error:", error);
      res.status(500).json({ error: "Failed to get place details" });
    }
  });

  // Carrier management endpoints
  app.get("/api/carriers", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const allCarriers = await storage.getCarriers();
      res.json(allCarriers);
    } catch (error) {
      console.error("Failed to get carriers:", error);
      res.status(500).json({ error: "Failed to get carriers" });
    }
  });

  app.get("/api/carriers/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const carrier = await storage.getCarrier(req.params.id);
      if (!carrier) return res.status(404).json({ error: "Carrier not found" });
      res.json(carrier);
    } catch (error) {
      console.error("Failed to get carrier:", error);
      res.status(500).json({ error: "Failed to get carrier" });
    }
  });

  app.post("/api/carriers", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const parsed = insertCarrierSchema.parse(req.body);
      const carrier = await storage.createCarrier(parsed);
      res.status(201).json(carrier);
    } catch (error: any) {
      console.error("Failed to create carrier:", error);
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid carrier data", details: error.errors });
      res.status(500).json({ error: "Failed to create carrier" });
    }
  });

  app.patch("/api/carriers/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const parsed = updateCarrierSchema.parse(req.body);
      const updated = await storage.updateCarrier(req.params.id, parsed);
      if (!updated) return res.status(404).json({ error: "Carrier not found" });
      res.json(updated);
    } catch (error: any) {
      console.error("Failed to update carrier:", error);
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid carrier data", details: error.errors });
      res.status(500).json({ error: "Failed to update carrier" });
    }
  });

  app.delete("/api/carriers/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const deleted = await storage.deleteCarrier(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Carrier not found" });
      res.json({ success: true });
    } catch (error) {
      console.error("Failed to delete carrier:", error);
      res.status(500).json({ error: "Failed to delete carrier" });
    }
  });

  app.get("/api/carrier-rates", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const rates = await storage.getCarrierRates();
      res.json(rates);
    } catch (error) {
      res.status(500).json({ error: "Failed to get carrier rates" });
    }
  });

  app.post("/api/carrier-rates", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const parsed = insertCarrierRateSchema.parse(req.body);
      const carrier = await storage.getCarrier(parsed.carrierId);
      if (!carrier) return res.status(400).json({ error: "Carrier not found" });
      const rate = await storage.addCarrierRate(parsed);
      res.status(201).json(rate);
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid rate data", details: error.errors });
      res.status(500).json({ error: "Failed to add carrier rate" });
    }
  });

  app.patch("/api/carrier-rates/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const parsed = updateCarrierRateSchema.parse(req.body);
      if (parsed.carrierId) {
        const carrier = await storage.getCarrier(parsed.carrierId);
        if (!carrier) return res.status(400).json({ error: "Carrier not found" });
      }
      const updated = await storage.updateCarrierRate(req.params.id, parsed);
      if (!updated) return res.status(404).json({ error: "Rate not found" });
      res.json(updated);
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid rate data", details: error.errors });
      res.status(500).json({ error: "Failed to update carrier rate" });
    }
  });

  app.delete("/api/carrier-rates/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const deleted = await storage.deleteCarrierRate(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Rate not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete carrier rate" });
    }
  });

  // ========== TERMINALS ==========
  app.get("/api/terminals", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const allTerminals = await storage.getTerminals();
      res.json(allTerminals);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch terminals" });
    }
  });

  app.get("/api/terminals/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const terminal = await storage.getTerminal(req.params.id);
      if (!terminal) return res.status(404).json({ error: "Terminal not found" });
      res.json(terminal);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch terminal" });
    }
  });

  app.post("/api/terminals", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const { insertTerminalSchema } = await import("@shared/schema");
      const parsed = insertTerminalSchema.parse(req.body);
      const terminal = await storage.createTerminal(parsed);
      res.status(201).json(terminal);
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to create terminal" });
    }
  });

  app.patch("/api/terminals/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const { updateTerminalSchema } = await import("@shared/schema");
      const parsed = updateTerminalSchema.parse(req.body);
      const terminal = await storage.updateTerminal(req.params.id, parsed);
      if (!terminal) return res.status(404).json({ error: "Terminal not found" });
      res.json(terminal);
    } catch (error: any) {
      res.status(400).json({ error: error.message || "Failed to update terminal" });
    }
  });

  app.delete("/api/terminals/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "carriers"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const deleted = await storage.deleteTerminal(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Terminal not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete terminal" });
    }
  });

  // ========== LEADS CRM ==========
  app.get("/api/booking/:leadId", async (req, res) => {
    try {
      const lead = await storage.getLead(req.params.leadId);
      if (!lead) return res.status(404).json({ error: "Booking not found" });
      let vehicles = await storage.getLeadVehicles(lead.id);
      if (vehicles.length === 0 && (lead.vehicleYear || lead.vehicleMake || lead.vehicleModel)) {
        await storage.addLeadVehicle(lead.id, {
          vehicleType: lead.vehicleType || "sedan",
          year: lead.vehicleYear || "",
          make: lead.vehicleMake || "",
          model: lead.vehicleModel || "",
          vin: "",
          operable: true,
          notes: "",
          rate: lead.quotedPrice || null,
        });
        vehicles = await storage.getLeadVehicles(lead.id);
      }
      let orderNumber = null;
      if (lead.convertedOrderId) {
        try {
          const order = await storage.getOrder(lead.convertedOrderId);
          if (order) orderNumber = order.orderNumber;
        } catch {}
      }
      res.json({
        id: lead.id,
        leadNumber: lead.leadNumber,
        name: lead.name,
        email: lead.email,
        phone: lead.phone,
        pickupCity: lead.pickupCity,
        dropoffCity: lead.dropoffCity,
        vehicleType: lead.vehicleType,
        vehicleYear: lead.vehicleYear,
        vehicleMake: lead.vehicleMake,
        vehicleModel: lead.vehicleModel,
        quotedPrice: lead.quotedPrice,
        shipDate: lead.shipDate,
        kanbanStatus: lead.kanbanStatus,
        convertedOrderId: lead.convertedOrderId,
        orderNumber,
        vehicles,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to load booking" });
    }
  });

  app.post("/api/booking/:leadId/complete", async (req, res) => {
    try {
      const lead = await storage.getLead(req.params.leadId);
      if (!lead) return res.status(404).json({ error: "Booking not found" });
      if (lead.convertedOrderId) return res.status(400).json({ error: "This booking has already been completed" });

      const {
        pickupAddress, pickupContact, pickupContactPhone, pickupDate, pickupTime, pickupNotes,
        dropoffAddress, dropoffContact, dropoffContactPhone, dropoffDate, dropoffTime, dropoffNotes,
        billingAddress, vehicleVins,
      } = req.body;

      if (!pickupAddress || !pickupContact || !pickupContactPhone) {
        return res.status(400).json({ error: "Pick-up address and contact are required" });
      }
      if (!dropoffAddress || !dropoffContact || !dropoffContactPhone) {
        return res.status(400).json({ error: "Drop-off address and contact are required" });
      }

      const leadVehiclesData = await storage.getLeadVehicles(lead.id);
      const vinMap: Record<string, string> = vehicleVins || {};
      for (const v of leadVehiclesData) {
        if (!v.vin && vinMap[v.id]) {
          v.vin = vinMap[v.id];
          try { await storage.updateLeadVehicle(v.id, { vin: vinMap[v.id] }); } catch {}
        }
      }
      const firstVehicle = leadVehiclesData[0];
      const totalRate = leadVehiclesData.reduce((sum, v) => sum + (v.rate ? parseFloat(String(v.rate)) : 0), 0);
      const finalTotal = totalRate > 0 ? String(totalRate) : (lead.quotedPrice || "0");

      const orderNumber = await storage.getNextSequenceNumber();
      const order = await storage.createManualOrder({
        orderNumber,
        name: lead.name,
        email: lead.email || "",
        phone: lead.phone || "",
        pickupCity: lead.pickupCity || "",
        dropoffCity: lead.dropoffCity || "",
        vehicleType: firstVehicle?.vehicleType || lead.vehicleType || "sedan",
        year: firstVehicle?.year || lead.vehicleYear || "",
        make: firstVehicle?.make || lead.vehicleMake || "",
        model: firstVehicle?.model || lead.vehicleModel || "",
        vin: firstVehicle?.vin || vinMap["legacy"] || "",
        pickupAddress: pickupAddress || "",
        dropoffAddress: dropoffAddress || "",
        subtotal: finalTotal,
        taxAmount: "0",
        processingFee: "0",
        total: finalTotal,
        dealSource: lead.source || "booking-portal",
        shipDate: lead.shipDate || undefined,
      });

      if (leadVehiclesData.length > 0) {
        for (const v of leadVehiclesData) {
          await storage.addOrderVehicle(order.id, {
            vehicleType: v.vehicleType || "sedan",
            year: v.year,
            make: v.make,
            model: v.model,
            vin: v.vin,
            operable: v.operable,
            notes: v.notes,
            rate: v.rate ? String(v.rate) : null,
          } as any);
        }
      } else {
        const legacyVin = vinMap["legacy"] || "";
        await storage.addOrderVehicle(order.id, {
          vehicleType: lead.vehicleType || "sedan",
          year: lead.vehicleYear,
          make: lead.vehicleMake,
          model: lead.vehicleModel,
          vin: legacyVin,
          rate: lead.quotedPrice || null,
        } as any);
      }

      await storage.updateOrderDetails(order.id, {
        pickupContact,
        pickupContactPhone,
        pickupDate: pickupDate || undefined,
        pickupTime: pickupTime || undefined,
        pickupNotes: pickupNotes || undefined,
        dropoffContact,
        dropoffContactPhone,
        dropoffDate: dropoffDate || undefined,
        dropoffTime: dropoffTime || undefined,
        dropoffNotes: dropoffNotes || undefined,
        billingAddress: billingAddress || undefined,
        vehicleOperable: firstVehicle?.operable !== undefined ? firstVehicle.operable : true,
        vehicleNotes: firstVehicle?.notes || undefined,
      } as any);

      await storage.updateLead(req.params.leadId, {
        convertedOrderId: order.id,
        kanbanStatus: "booked",
      } as any);

      await storage.updateOrderDetails(order.id, { convertedLeadId: req.params.leadId } as any);

      await storage.addLeadActivity(req.params.leadId, {
        type: "converted",
        description: `Customer completed booking portal → Order #${orderNumber} (${leadVehiclesData.length} vehicle${leadVehiclesData.length !== 1 ? 's' : ''})`,
        createdBy: "Customer (Booking Portal)",
      });

      broadcast("orders-updated");
      broadcast("leads-updated");
      res.json({ orderNumber: order.orderNumber, orderId: order.id });
    } catch (error) {
      console.error("Booking completion error:", error);
      res.status(500).json({ error: "Failed to complete booking" });
    }
  });

  app.post("/api/orders/:id/signnow/prepare", async (req, res) => {
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const vehicles = await storage.getOrderVehicles(req.params.id);
      const vData = vehicles.map(v => ({
        vehicleType: v.vehicleType, year: v.year, make: v.make, model: v.model,
        vin: v.vin, operable: (v as any).operable, notes: (v as any).notes, rate: (v as any).rate
      }));

      const pdfBuffer = await generateContractPDF(order as any, vData);
      const snDocId = await uploadDocumentToSignNow(pdfBuffer, `NitroAT_Order_${order.orderNumber}.pdf`);

      await storage.updateOrderDetails(order.id, { signnowDocumentId: snDocId, signnowStatus: "prepared" });

      const editorLink = `https://app.signnow.com/webapp/document/${snDocId}`;

      res.json({ documentId: snDocId, editorLink });
    } catch (error) {
      console.error("SignNow prepare error:", error);
      res.status(500).json({ error: "Failed to prepare signing document" });
    }
  });

  app.post("/api/orders/:id/signnow/send-invite", async (req, res) => {
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const snDocId = order.signnowDocumentId;
      if (!snDocId) return res.status(400).json({ error: "No document prepared yet. Please prepare the e-sign first." });

      if (order.signnowStatus === "signed") {
        return res.status(400).json({ error: "Document already signed. Prepare a new document first." });
      }

      const customerEmail = order.email || "customer@placeholder.com";
      const result = await createEmbeddedInvite(snDocId, customerEmail, order.name);

      await storage.updateOrderDetails(order.id, { signnowStatus: "pending" });

      res.json({ signingLink: result.signingLink, documentId: snDocId });
    } catch (error) {
      console.error("SignNow send-invite error:", error);
      res.status(500).json({ error: "Failed to send signing invite. Make sure you have added signature fields in SignNow first." });
    }
  });

  app.post("/api/orders/:id/signnow/regenerate", async (req, res) => {
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      if (!order.signnowDocumentId) {
        return res.json({ regenerated: false, message: "No e-sign document exists yet" });
      }

      if (order.signnowStatus === "signed") {
        return res.json({ regenerated: false, message: "Document already signed — cannot regenerate" });
      }

      const vehicles = await storage.getOrderVehicles(req.params.id);
      const vData = vehicles.map(v => ({
        vehicleType: v.vehicleType, year: v.year, make: v.make, model: v.model,
        vin: v.vin, operable: (v as any).operable, notes: (v as any).notes, rate: (v as any).rate
      }));

      const pdfBuffer = await generateContractPDF(order as any, vData);
      const snDocId = await uploadDocumentToSignNow(pdfBuffer, `NitroAT_Order_${order.orderNumber}.pdf`);

      await storage.updateOrderDetails(order.id, { signnowDocumentId: snDocId, signnowStatus: "prepared" });

      const editorLink = `https://app.signnow.com/webapp/document/${snDocId}`;

      res.json({ regenerated: true, documentId: snDocId, editorLink });
    } catch (error) {
      console.error("SignNow regenerate error:", error);
      res.status(500).json({ error: "Failed to regenerate signing document" });
    }
  });

  app.get("/api/orders/:id/signnow/status", async (req, res) => {
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const snDocId = order.signnowDocumentId;
      if (!snDocId) return res.json({ status: "none", isSigned: false });

      const status = await getDocumentStatus(snDocId) as { status: string; isSigned: boolean; signingLink?: string };

      if (status.isSigned && order.signnowStatus !== "signed") {
        await storage.updateOrderDetails(order.id, { signnowStatus: "signed" });

        try {
          const signedPdf = await downloadSignedDocument(snDocId);
          const { client, fromEmail } = await getUncachableResendClient();
          await client.emails.send({
            from: fromEmail,
            to: ["sales@nitroautotransport.com"],
            subject: `Signed Agreement - Order #${order.orderNumber} - ${order.name}`,
            html: `<p>The customer <strong>${order.name}</strong> has signed the service agreement for Order <strong>#${order.orderNumber}</strong>.</p>
              <p><strong>Route:</strong> ${order.pickupCity} → ${order.dropoffCity}</p>
              <p><strong>Total:</strong> $${order.total || "0.00"}</p>
              <p>The signed agreement is attached.</p>
              <p>— Nitro Auto Transport System</p>`,
            attachments: [
              {
                filename: `NitroAT_SignedAgreement_${order.orderNumber}.pdf`,
                content: signedPdf.toString("base64"),
              },
            ],
          });
          console.log(`Signed agreement emailed for order #${order.orderNumber}`);
        } catch (emailErr) {
          console.error("Email sending error (non-fatal):", emailErr);
        }
      }

      res.json(status);
    } catch (error) {
      console.error("SignNow status error:", error);
      res.status(500).json({ error: "Failed to check signing status" });
    }
  });

  app.get("/api/orders/:id/signnow/download", async (req, res) => {
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const snDocId = order.signnowDocumentId;
      if (!snDocId) return res.status(404).json({ error: "No signed document available" });

      const pdfBuffer = await downloadSignedDocument(snDocId);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="NitroAT_Agreement_${order.orderNumber}.pdf"`);
      res.send(pdfBuffer);
    } catch (error) {
      console.error("SignNow download error:", error);
      res.status(500).json({ error: "Failed to download document" });
    }
  });

  app.get("/api/freshbooks/status", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const connected = await isConnected();
      res.json({ connected });
    } catch {
      res.json({ connected: false });
    }
  });

  function getFreshBooksRedirectUri(req: Request): string {
    if (process.env.FRESHBOOKS_REDIRECT_URI) return process.env.FRESHBOOKS_REDIRECT_URI;
    const domain = process.env.REPLIT_DOMAINS?.split(",")[0];
    if (domain) return `https://${domain}/api/freshbooks/callback`;
    const protocol = req.headers["x-forwarded-proto"] || "https";
    const host = req.headers.host || "localhost:5000";
    return `${protocol}://${host}/api/freshbooks/callback`;
  }

  app.get("/api/freshbooks/redirect-uri", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    res.json({ redirectUri: getFreshBooksRedirectUri(req) });
  });

  app.post("/api/freshbooks/disconnect", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      await freshbooksDisconnect();
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/freshbooks/connect", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const redirectUri = getFreshBooksRedirectUri(req);
      const state = generateOAuthState();
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("INSERT INTO app_settings (key, value, updated_at) VALUES ('freshbooks_oauth_state', $1, NOW()) ON CONFLICT (key) DO UPDATE SET value = $1, updated_at = NOW()", [state]);
      p.end();
      const url = getAuthorizationUrl(redirectUri, state);
      res.json({ authUrl: url });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/freshbooks/callback", async (req, res) => {
    try {
      const code = req.query.code as string;
      const state = req.query.state as string;
      if (!code) return res.status(400).send("Missing authorization code");
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const stateResult = await p.query("SELECT value FROM app_settings WHERE key = 'freshbooks_oauth_state'");
      const expectedState = stateResult.rows[0]?.value;
      if (!state || !expectedState || state !== expectedState) {
        p.end();
        return res.status(400).send("<html><body><h2>Invalid Request</h2><p>OAuth state mismatch. Please try connecting again from the Invoice tab.</p></body></html>");
      }
      await p.query("DELETE FROM app_settings WHERE key = 'freshbooks_oauth_state'");
      p.end();
      const redirectUri = getFreshBooksRedirectUri(req);
      await exchangeCodeForTokens(code, redirectUri);
      await getAccountId();
      res.send(`<html><body><h2>FreshBooks Connected Successfully!</h2><p>You can close this tab and return to Nitro Auto Transport.</p><script>window.close();</script></body></html>`);
    } catch (error: any) {
      console.error("FreshBooks callback error:", error);
      res.status(500).send(`<html><body><h2>Connection Failed</h2><p>${error.message}</p></body></html>`);
    }
  });

  app.post("/api/orders/:id/freshbooks/create-invoice", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const connected = await isConnected();
      if (!connected) return res.status(400).json({ error: "FreshBooks not connected. Please connect first." });

      const accountId = await getAccountId();
      const o = order as any;

      const clientId = await findOrCreateClient(
        accountId,
        order.name,
        order.email || "noemail@placeholder.com",
        order.phone || ""
      );

      const today = new Date().toISOString().split("T")[0];
      let vinPart = o.vin || "";
      const vehicles = await storage.getOrderVehicles(order.id);
      if (!vinPart && vehicles.length > 0 && vehicles[0].vin) {
        vinPart = vehicles[0].vin;
      }
      const vehicleInfo = `${o.year || ""} ${o.make || ""} ${o.model || ""}`.trim();
      const routeDesc = o.contractTransportDesc || `${o.pickupCity || ""} to ${o.dropoffCity || ""}`.trim();
      const descParts = [vehicleInfo, vinPart, routeDesc].filter(Boolean);
      const invoiceDesc = descParts.join(" — ");

      const lines: InvoiceLineItem[] = [];

      const subtotal = parseFloat(order.subtotal || "0");
      if (subtotal > 0) {
        lines.push({
          name: "Vehicle Transport",
          description: invoiceDesc || "Vehicle transportation service",
          amount: subtotal.toFixed(2),
          qty: "1",
        });
      }

      const tax = parseFloat(order.taxAmount || "0");
      if (tax > 0) {
        lines.push({
          name: "Tax",
          description: "Applicable tax",
          amount: tax.toFixed(2),
          qty: "1",
        });
      }

      const processingFee = parseFloat(order.processingFee || "0");
      if (processingFee > 0) {
        lines.push({
          name: "Processing Fee",
          description: "Credit card processing fee",
          amount: processingFee.toFixed(2),
          qty: "1",
        });
      }

      if (lines.length === 0) {
        lines.push({
          name: "Vehicle Transport",
          description: invoiceDesc || "Vehicle transportation service",
          amount: order.total || "0.00",
          qty: "1",
        });
      }

      const notes = `Order #${order.orderNumber} — ${order.name}\n\nPlease send e-transfer to payments@nitroautotransport.com`;
      let invoice: any = null;
      let invoiceNumber = order.orderNumber;

      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          invoice = await createInvoice(
            accountId,
            clientId,
            invoiceNumber,
            today,
            lines,
            notes,
            "CAD"
          );
          break;
        } catch (err: any) {
          if (err.message?.includes("422") && attempt < 9) {
            invoiceNumber = `${order.orderNumber}-${attempt + 2}`;
            continue;
          }
          throw err;
        }
      }

      if (invoice?.id) {
        const { Pool } = await import("pg");
        const p = new Pool({ connectionString: process.env.DATABASE_URL });
        await p.query("UPDATE orders SET freshbooks_invoice_id = $1 WHERE id = $2", [String(invoice.invoiceid || invoice.id), order.id]);
        p.end();
      }

      res.json({
        success: true,
        invoiceId: invoice?.invoiceid || invoice?.id,
        invoiceNumber: invoice?.invoice_number,
        status: invoice?.status,
      });
    } catch (error: any) {
      console.error("FreshBooks create invoice error:", error);
      res.status(500).json({ error: error.message || "Failed to create invoice" });
    }
  });

  app.get("/api/orders/:id/freshbooks/invoice", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const connected = await isConnected();
      if (!connected) return res.json({ found: false, reason: "not_connected" });

      const accountId = await getAccountId();

      let inv: any = null;

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const storedResult = await p.query("SELECT freshbooks_invoice_id FROM orders WHERE id = $1", [order.id]);
      const storedInvoiceId = storedResult.rows[0]?.freshbooks_invoice_id;
      p.end();

      if (storedInvoiceId) {
        try {
          inv = await getInvoice(accountId, parseInt(storedInvoiceId));
        } catch (e) {
          console.error("Failed to fetch invoice by stored ID:", e);
        }
      }

      if (!inv) {
        const invoices = await listInvoicesByNumber(accountId, order.orderNumber);
        if (invoices.length === 0) return res.json({ found: false });
        const latest = invoices[invoices.length - 1];
        inv = await getInvoice(accountId, latest.id);
      }

      if (!inv) return res.json({ found: false });
      console.log("FB raw invoice lines:", JSON.stringify(inv.lines));
      const lines = (inv.lines || []).map((l: any) => ({
        name: l.name || "",
        description: l.description || "",
        amount: l.amount?.amount || l.unit_cost?.amount || "0",
        qty: l.qty || "1",
      }));
      res.json({
        found: true,
        invoiceId: inv.invoiceid || inv.id,
        invoiceNumber: inv.invoice_number,
        status: inv.status,
        amount: inv.amount?.amount,
        outstanding: inv.outstanding?.amount,
        createDate: inv.create_date,
        dueDate: inv.due_date,
        currencyCode: inv.currency_code,
        customerName: `${inv.fname || ""} ${inv.lname || ""}`.trim(),
        customerEmail: inv.email || "",
        notes: inv.notes || "",
        lines,
        shareLink: inv.links?.client_view || inv.links?.view || null,
        sentDate: inv.sent_date || null,
        lastViewedAt: inv.last_order_status || null,
      });
    } catch (error: any) {
      console.error("FreshBooks get invoice error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/orders/:id/freshbooks/send", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const accountId = await getAccountId();

      let invoiceId: number | null = null;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const storedResult = await p.query("SELECT freshbooks_invoice_id FROM orders WHERE id = $1", [order.id]);
      const storedInvoiceId = storedResult.rows[0]?.freshbooks_invoice_id;
      p.end();

      if (storedInvoiceId) {
        invoiceId = parseInt(storedInvoiceId);
      } else {
        const invoices = await listInvoicesByNumber(accountId, order.orderNumber);
        if (invoices.length > 0) invoiceId = invoices[invoices.length - 1].invoiceid || invoices[invoices.length - 1].id;
      }

      if (!invoiceId) return res.status(404).json({ error: "Invoice not found" });

      const customerEmail = order.email;
      if (!customerEmail) return res.status(400).json({ error: "No customer email on this order" });

      await sendInvoiceByEmail(accountId, invoiceId, customerEmail);
      res.json({ success: true });
    } catch (error: any) {
      console.error("FreshBooks send invoice error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.delete("/api/orders/:id/freshbooks/invoice", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const connected = await isConnected();
      if (!connected) return res.status(400).json({ error: "FreshBooks not connected" });

      const accountId = await getAccountId();

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const storedResult = await p.query("SELECT freshbooks_invoice_id FROM orders WHERE id = $1", [order.id]);
      const storedInvoiceId = storedResult.rows[0]?.freshbooks_invoice_id;

      let invoiceId: number | null = null;
      if (storedInvoiceId) {
        invoiceId = parseInt(storedInvoiceId);
      } else {
        const invoices = await listInvoicesByNumber(accountId, order.orderNumber);
        if (invoices.length > 0) invoiceId = invoices[invoices.length - 1].id;
      }

      if (!invoiceId) return res.status(404).json({ error: "No invoice found" });

      await deleteInvoice(accountId, invoiceId);
      await p.query("UPDATE orders SET freshbooks_invoice_id = NULL WHERE id = $1", [order.id]);
      p.end();

      res.json({ success: true });
    } catch (error: any) {
      console.error("FreshBooks delete invoice error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/orders/:id/freshbooks/pdf", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const connected = await isConnected();
      if (!connected) return res.status(400).json({ error: "FreshBooks not connected" });

      const accountId = await getAccountId();

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const storedResult = await p.query("SELECT freshbooks_invoice_id FROM orders WHERE id = $1", [order.id]);
      const storedInvoiceId = storedResult.rows[0]?.freshbooks_invoice_id;
      p.end();

      let invoiceId: number | null = null;
      if (storedInvoiceId) {
        invoiceId = parseInt(storedInvoiceId);
      } else {
        const invoices = await listInvoicesByNumber(accountId, order.orderNumber);
        if (invoices.length > 0) invoiceId = invoices[invoices.length - 1].id;
      }

      if (!invoiceId) return res.status(404).json({ error: "No invoice found" });

      const pdfBuffer = await getInvoicePdf(accountId, invoiceId);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="invoice-${order.orderNumber}.pdf"`);
      res.send(pdfBuffer);
    } catch (error: any) {
      console.error("FreshBooks PDF error:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/leads", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const allLeads = await storage.getLeads();
      const enriched = await Promise.all(allLeads.map(async (lead) => {
        let vehicles = await storage.getLeadVehicles(lead.id);
        if (vehicles.length === 0 && (lead.vehicleYear || lead.vehicleMake || lead.vehicleModel)) {
          await storage.addLeadVehicle(lead.id, {
            vehicleType: lead.vehicleType || "sedan",
            year: lead.vehicleYear || "",
            make: lead.vehicleMake || "",
            model: lead.vehicleModel || "",
            vin: "",
            operable: true,
            notes: "",
            rate: lead.quotedPrice || null,
          });
          vehicles = await storage.getLeadVehicles(lead.id);
        }
        const vehicleTotalRate = vehicles.reduce((sum, v) => {
          const r = v.rate ? parseFloat(String(v.rate)) : 0;
          return sum + (isNaN(r) ? 0 : r);
        }, 0);
        return {
          ...lead,
          vehicleCount: vehicles.length,
          vehicleTotalRate: vehicleTotalRate > 0 ? vehicleTotalRate : null,
          vehicleSummary: vehicles.length > 0
            ? vehicles.map(v => [v.year, v.make, v.model].filter(Boolean).join(" ")).filter(s => s.trim()).join(", ")
            : null,
        };
      }));
      res.json(enriched);
    } catch (error) {
      res.status(500).json({ error: "Failed to get leads" });
    }
  });

  app.get("/api/leads/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const lead = await storage.getLead(req.params.id);
      if (!lead) return res.status(404).json({ error: "Lead not found" });
      res.json(lead);
    } catch (error) {
      res.status(500).json({ error: "Failed to get lead" });
    }
  });

  app.post("/api/leads", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "quotepro"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const { vehicles, ...leadData } = req.body;
      const parsed = insertLeadSchema.parse(leadData);
      const createData: any = { ...parsed };
      if (parsed.shipDate) createData.shipDate = new Date(parsed.shipDate);
      const lead = await storage.createLead(createData);

      if (Array.isArray(vehicles) && vehicles.length > 0) {
        for (const v of vehicles) {
          if (v.year || v.make || v.model || v.vehicleType || v.rate) {
            const parsedRate = v.rate ? parseFloat(String(v.rate)) : NaN;
            await storage.addLeadVehicle(lead.id, {
              vehicleType: String(v.vehicleType || ""),
              year: String(v.year || ""),
              make: String(v.make || ""),
              model: String(v.model || ""),
              vin: String(v.vin || ""),
              operable: v.operable !== false,
              notes: String(v.notes || ""),
              rate: !isNaN(parsedRate) ? String(parsedRate) : null,
            });
          }
        }
      }

      broadcast("leads-updated");
      res.status(201).json(lead);
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid lead data", details: error.errors });
      res.status(500).json({ error: "Failed to create lead" });
    }
  });

  app.patch("/api/leads/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "quotepro"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const parsed = updateLeadSchema.parse(req.body);
      const updateData: any = { ...parsed };
      if (parsed.shipDate) {
        updateData.shipDate = new Date(parsed.shipDate);
      } else if (parsed.shipDate === null || parsed.shipDate === "") {
        updateData.shipDate = null;
      }
      if (parsed.assignedTo === null) updateData.assignedTo = null;
      if (parsed.quotedPrice === null || parsed.quotedPrice === "") updateData.quotedPrice = null;
      const updated = await storage.updateLead(req.params.id, updateData);
      if (!updated) return res.status(404).json({ error: "Lead not found" });
      broadcast("leads-updated");
      broadcast("lead-detail-updated", { leadId: req.params.id });
      res.json(updated);
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid lead data" });
      res.status(500).json({ error: "Failed to update lead" });
    }
  });

  app.delete("/api/leads/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "quotepro"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const deleted = await storage.deleteLead(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Lead not found" });
      broadcast("leads-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete lead" });
    }
  });

  app.patch("/api/leads/:id/kanban-status", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "quotepro"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const { status } = req.body;
      if (!status) return res.status(400).json({ error: "Status is required" });
      const updated = await storage.updateLeadKanbanStatus(req.params.id, status);
      if (!updated) return res.status(404).json({ error: "Lead not found" });
      broadcast("leads-updated");
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update lead status" });
    }
  });

  app.post("/api/leads/:id/convert-to-order", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "quotepro"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const lead = await storage.getLead(req.params.id);
      if (!lead) return res.status(404).json({ error: "Lead not found" });
      if (lead.convertedOrderId) return res.status(400).json({ error: "Lead already converted" });

      const leadVehicles = await storage.getLeadVehicles(req.params.id);
      const totalVehicleRate = leadVehicles.reduce((sum, v) => sum + (v.rate ? parseFloat(String(v.rate)) : 0), 0);
      const useVehicleRates = leadVehicles.length > 0 && totalVehicleRate > 0;

      const subtotal = useVehicleRates ? String(totalVehicleRate) : (lead.subtotal || lead.quotedPrice || "0");
      const taxAmount = lead.taxAmount || "0";
      const processingFee = lead.processingFee || "0";
      const total = useVehicleRates
        ? String(totalVehicleRate + parseFloat(taxAmount) + parseFloat(processingFee))
        : (lead.quotedPrice || "0");

      const orderNumber = await storage.getNextSequenceNumber();
      const order = await storage.createManualOrder({
        orderNumber,
        name: lead.name,
        email: lead.email || "",
        phone: lead.phone || "",
        pickupCity: lead.pickupCity || "",
        dropoffCity: lead.dropoffCity || "",
        vehicleType: lead.vehicleType || "sedan",
        year: lead.vehicleYear || "",
        make: lead.vehicleMake || "",
        model: lead.vehicleModel || "",
        shipDate: lead.shipDate || undefined,
        subtotal,
        taxAmount,
        processingFee,
        total,
        dealSource: lead.source || "lead",
      });

      await storage.updateOrderDetails(order.id, { convertedLeadId: req.params.id } as any);

      if (leadVehicles.length > 0) {
        for (const v of leadVehicles) {
          const created = await storage.addOrderVehicle(order.id, {
            vehicleType: v.vehicleType || "",
            year: v.year || "",
            make: v.make || "",
            model: v.model || "",
            vin: v.vin || "",
          });
          if (v.rate || v.operable !== undefined || v.notes) {
            await storage.updateOrderVehicle(created.id, {
              ...(v.rate ? { rate: String(v.rate) } : {}),
              ...(v.operable !== undefined ? { operable: v.operable } : {}),
              ...(v.notes ? { notes: v.notes } : {}),
            } as any);
          }
        }
      }

      const activities = await storage.getLeadActivities(req.params.id);
      for (const activity of activities.reverse()) {
        const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
        await storage.addOrderNote(order.id, {
          content: `[From Lead] ${activity.description}`,
          createdBy: activity.createdBy || staffUser?.name || "System",
        });
      }

      await storage.updateLead(req.params.id, { convertedOrderId: order.id, kanbanStatus: "booked" } as any);
      await storage.addLeadActivity(req.params.id, { type: "converted", description: `Converted to order #${order.orderNumber}` });

      broadcast("leads-updated");
      broadcast("orders-updated");
      res.json(order);
    } catch (error) {
      console.error("Lead conversion error:", error);
      res.status(500).json({ error: "Failed to convert lead to order" });
    }
  });

  app.post("/api/orders/:id/move-to-leads", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!(await hasPermission(req, "quotepro"))) return res.status(403).json({ error: "Insufficient permissions" });
    try {
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });
      const lead = await storage.createLead({
        name: order.name || "Unknown",
        email: order.email || "",
        phone: order.phone || "",
        pickupCity: order.pickupCity || "",
        dropoffCity: order.dropoffCity || "",
        vehicleType: order.vehicleType || "",
        vehicleYear: order.year || "",
        vehicleMake: order.make || "",
        vehicleModel: order.model || "",
        shipDate: order.shipDate || null,
        source: (order as any).dealSource || "Order",
        kanbanStatus: "not_contacted",
        quotedPrice: order.total?.toString() || null,
        subtotal: order.subtotal?.toString() || null,
        taxAmount: order.taxAmount?.toString() || null,
        processingFee: order.processingFee?.toString() || null,
        notes: `Created from order #${order.orderNumber}`,
      } as any);
      await storage.addLeadActivity(lead.id, {
        type: "status_change",
        description: `Lead created from order #${order.orderNumber}`,
        createdBy: (await storage.getStaffUser((req.session as any).staffUserId))?.name || "Unknown",
      });
      broadcast("leads-updated");
      broadcast("orders-updated");
      res.json(lead);
    } catch (error) {
      console.error("Move to leads error:", error);
      res.status(500).json({ error: "Failed to move order to leads" });
    }
  });

  app.get("/api/leads/:id/activities", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const activities = await storage.getLeadActivities(req.params.id);
      res.json(activities);
    } catch (error) {
      res.status(500).json({ error: "Failed to get lead activities" });
    }
  });

  app.post("/api/leads/:id/activities", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { type, description } = req.body;
      if (!type || !description) return res.status(400).json({ error: "Type and description are required" });
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      const activity = await storage.addLeadActivity(req.params.id, { type, description, createdBy: staffUser?.name || "Unknown" });
      res.status(201).json(activity);
    } catch (error) {
      res.status(500).json({ error: "Failed to add activity" });
    }
  });

  // ========== LEAD VEHICLES ==========
  app.get("/api/leads/:id/vehicles", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      let vehicles = await storage.getLeadVehicles(req.params.id);
      if (vehicles.length === 0) {
        const lead = await storage.getLead(req.params.id);
        if (lead && (lead.vehicleYear || lead.vehicleMake || lead.vehicleModel)) {
          await storage.addLeadVehicle(lead.id, {
            vehicleType: lead.vehicleType || "sedan",
            year: lead.vehicleYear || "",
            make: lead.vehicleMake || "",
            model: lead.vehicleModel || "",
            vin: "",
            operable: true,
            notes: "",
            rate: lead.quotedPrice || null,
          });
          vehicles = await storage.getLeadVehicles(req.params.id);
        }
      }
      res.json(vehicles);
    } catch (error) {
      res.status(500).json({ error: "Failed to get lead vehicles" });
    }
  });

  app.post("/api/leads/:id/vehicles", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { vehicleType, year, make, model, vin, operable, notes, rate } = req.body;
      const vehicle = await storage.addLeadVehicle(req.params.id, { vehicleType, year, make, model, vin, operable, notes, rate });
      broadcast("lead-detail-updated", { leadId: req.params.id });
      res.status(201).json(vehicle);
    } catch (error) {
      res.status(500).json({ error: "Failed to add vehicle" });
    }
  });

  app.patch("/api/lead-vehicles/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const vehicle = await storage.updateLeadVehicle(req.params.id, req.body);
      if (!vehicle) return res.status(404).json({ error: "Vehicle not found" });
      broadcast("lead-detail-updated", { leadId: (vehicle as any).leadId });
      res.json(vehicle);
    } catch (error) {
      res.status(500).json({ error: "Failed to update vehicle" });
    }
  });

  app.delete("/api/lead-vehicles/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const deleted = await storage.deleteLeadVehicle(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Vehicle not found" });
      broadcast("leads-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete vehicle" });
    }
  });

  app.post("/api/leads/:id/merge", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { secondaryLeadId } = req.body;
      if (!secondaryLeadId) return res.status(400).json({ error: "Secondary lead ID is required" });
      if (req.params.id === secondaryLeadId) return res.status(400).json({ error: "Cannot merge a lead with itself" });

      const result = await storage.mergeLeads(req.params.id, secondaryLeadId);
      if (!result) return res.status(404).json({ error: "One or both leads not found" });

      broadcast("leads-updated");
      broadcast("lead-detail-updated", { leadId: req.params.id });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to merge leads" });
    }
  });

  app.get("/api/leads/:id/merged", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const mergedLeads = await storage.getMergedLeads(req.params.id);
      res.json(mergedLeads);
    } catch (error) {
      res.status(500).json({ error: "Failed to get merged leads" });
    }
  });

  // ========== ORDER NOTES & TASKS ==========
  app.get("/api/orders/:id/notes", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const notes = await storage.getOrderNotes(req.params.id);
      res.json(notes);
    } catch (error) {
      res.status(500).json({ error: "Failed to get notes" });
    }
  });

  app.post("/api/orders/:id/notes", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { content } = req.body;
      if (!content) return res.status(400).json({ error: "Content is required" });
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      const note = await storage.addOrderNote(req.params.id, { content, createdBy: staffUser?.name || "Unknown" });
      broadcast("order-detail-updated", { orderId: req.params.id });
      res.status(201).json(note);
    } catch (error) {
      res.status(500).json({ error: "Failed to add note" });
    }
  });

  app.delete("/api/order-notes/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const deleted = await storage.deleteOrderNote(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Note not found" });
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete note" });
    }
  });

  app.get("/api/orders/:id/tasks", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const tasks = await storage.getOrderTasks(req.params.id);
      res.json(tasks);
    } catch (error) {
      res.status(500).json({ error: "Failed to get tasks" });
    }
  });

  app.post("/api/orders/:id/tasks", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { title, dueDate } = req.body;
      if (!title) return res.status(400).json({ error: "Title is required" });
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      const task = await storage.addOrderTask(req.params.id, { title, dueDate: dueDate ? new Date(dueDate) : null, createdBy: staffUser?.name || "Unknown" });
      broadcast("order-detail-updated", { orderId: req.params.id });
      res.status(201).json(task);
    } catch (error) {
      res.status(500).json({ error: "Failed to add task" });
    }
  });

  app.patch("/api/order-tasks/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const updated = await storage.updateOrderTask(req.params.id, req.body);
      if (!updated) return res.status(404).json({ error: "Task not found" });
      broadcast("orders-updated");
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update task" });
    }
  });

  app.delete("/api/order-tasks/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const deleted = await storage.deleteOrderTask(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Task not found" });
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete task" });
    }
  });

  // Stripe publishable key endpoint
  app.get("/api/stripe/publishable-key", async (_req, res) => {
    try {
      const publishableKey = await getStripePublishableKey();
      res.json({ publishableKey });
    } catch (error) {
      console.error("Failed to get Stripe publishable key:", error);
      res.status(500).json({ error: "Failed to get Stripe configuration" });
    }
  });

  // Create checkout session for $100 refundable booking deposit
  app.post("/api/create-checkout-session", async (req, res) => {
    try {
      const { orderId, orderNumber, customerEmail, pickupCity, dropoffCity, total } = req.body;

      if (!orderId || !orderNumber || !customerEmail) {
        return res.status(400).json({ error: "Order details are required" });
      }

      const stripe = await getUncachableStripeClient();

      const session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        line_items: [
          {
            price_data: {
              currency: 'cad',
              product_data: {
                name: 'Vehicle Transport Booking Deposit',
                description: `Order #${orderNumber}: ${pickupCity} to ${dropoffCity} - 100% Refundable`,
              },
              unit_amount: 10000, // $100.00 in cents
            },
            quantity: 1,
          },
        ],
        mode: 'payment',
        success_url: `${req.protocol}://${req.get('host')}/booking-success?session_id={CHECKOUT_SESSION_ID}&order_id=${orderId}`,
        cancel_url: `${req.protocol}://${req.get('host')}/booking-cancelled?order_id=${orderId}`,
        customer_email: customerEmail,
        metadata: {
          orderId,
          orderNumber,
          pickupCity,
          dropoffCity,
          totalQuote: total,
          depositType: 'refundable_booking',
        },
      });

      res.json({ url: session.url, sessionId: session.id });
    } catch (error: any) {
      console.error("Checkout session error:", error);
      res.status(500).json({ error: "Failed to create checkout session" });
    }
  });

  // Verify payment status
  app.get("/api/verify-payment/:sessionId", async (req, res) => {
    try {
      const { sessionId } = req.params;

      const stripe = await getUncachableStripeClient();
      const session = await stripe.checkout.sessions.retrieve(sessionId);

      res.json({
        status: session.payment_status,
        customerEmail: session.customer_email,
        metadata: session.metadata,
        amountTotal: session.amount_total,
      });
    } catch (error: any) {
      console.error("Payment verification error:", error);
      res.status(500).json({ error: "Failed to verify payment" });
    }
  });

  // Accounting API routes
  app.get("/api/orders/:id/accounting", async (req, res) => {
    try {
      const { id } = req.params;
      const [accounting, carriers, services] = await Promise.all([
        storage.getOrderAccounting(id),
        storage.getCarrierCosts(id),
        storage.getServiceCosts(id),
      ]);
      res.json({ accounting: accounting || null, carrierCosts: carriers, serviceCosts: services });
    } catch (error) {
      console.error("Get accounting error:", error);
      res.status(500).json({ error: "Failed to get accounting data" });
    }
  });

  app.get("/api/orders/:id/deal-summary-pdf", async (req, res) => {
    if (!req.session.staffUserId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    try {
      const { id } = req.params;
      const order = await storage.getOrder(id);
      if (!order) return res.status(404).json({ error: "Order not found" });

      const accounting = await storage.getOrderAccounting(id);
      const carrierCostsList = await storage.getCarrierCosts(id);
      const serviceCostsList = await storage.getServiceCosts(id);

      const PDFDocument = (await import("pdfkit")).default;
      const doc = new PDFDocument({ size: "LETTER", margin: 50 });

      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename=deal-summary-${order.orderNumber}.pdf`);
      doc.pipe(res);

      const n = (v: string | null | undefined) => { if (!v) return 0; const x = Number(v); return isNaN(x) ? 0 : x; };
      const fmt = (v: number) => `$${v.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;

      const saleAmount = n(accounting?.saleRevenue);
      const hstCollected = n(accounting?.hstCollected);
      const procFeeCollected = n(accounting?.processingFeeCollected);
      const procFeeCost = n(accounting?.processingFeeCost);
      const totalCarrierCost = carrierCostsList.reduce((s, c) => s + n(c.amountPaid), 0);
      const totalCarrierHst = carrierCostsList.reduce((s, c) => s + n(c.hstPaid), 0);
      const totalServiceCost = serviceCostsList.reduce((s, c) => s + n(c.amountPaid), 0);
      const totalServiceHst = serviceCostsList.reduce((s, c) => s + n(c.hstPaid), 0);
      const hstSurplus = hstCollected - totalCarrierHst - totalServiceHst;
      const procFeeProfit = procFeeCollected - procFeeCost;
      const refund = n(accounting?.refundAmount);
      const dealProfit = saleAmount - totalCarrierCost - totalServiceCost + procFeeProfit - refund + hstSurplus;
      const dealProfitPct = saleAmount > 0 ? (dealProfit / saleAmount) * 100 : 0;
      const salesPct = n(accounting?.salesAgentSplitPct);
      const salesCommission = dealProfit > 0 ? (salesPct / 100) * dealProfit : 0;
      const dispatchFlat = n(accounting?.dispatchAgentSplitFlat);

      doc.fontSize(18).font("Helvetica-Bold").text("Nitro Auto Transport", { align: "center" });
      doc.fontSize(12).font("Helvetica").text("Deal Summary", { align: "center" });
      doc.moveDown(0.5);
      doc.moveTo(50, doc.y).lineTo(562, doc.y).stroke("#cccccc");
      doc.moveDown(0.5);

      doc.fontSize(11).font("Helvetica-Bold").text(`Order #${order.orderNumber}`);
      doc.fontSize(10).font("Helvetica");
      doc.text(`Customer: ${order.name || "N/A"}`);
      doc.text(`Route: ${order.pickupCity || "N/A"} → ${order.dropoffCity || "N/A"}`);
      doc.text(`Quote Total: ${fmt(n(order.total))}`);
      doc.text(`Status: ${order.status || "N/A"}`);
      if (accounting?.deliveryMonth) doc.text(`Delivery Month: ${accounting.deliveryMonth}`);
      if (accounting?.revenueCollectedMonth) doc.text(`Revenue Collected Month: ${accounting.revenueCollectedMonth}`);
      doc.moveDown();

      doc.fontSize(12).font("Helvetica-Bold").fillColor("#047857").text("REVENUE");
      doc.fontSize(10).font("Helvetica").fillColor("#000000");
      doc.text(`Total Revenue: ${fmt(n(accounting?.revenue))}`);
      doc.text(`Sale Revenue: ${fmt(saleAmount)}`);
      doc.text(`HST Collected: ${fmt(hstCollected)}`);
      doc.text(`Processing Fee Collected: ${fmt(procFeeCollected)}`);
      doc.text(`Payment Method: ${accounting?.paymentMethod || "N/A"}`);
      doc.text(`Amount Received: ${fmt(n(accounting?.amountReceived))}`);
      doc.moveDown();

      doc.fontSize(12).font("Helvetica-Bold").fillColor("#b91c1c").text("EXPENSES");
      doc.fontSize(10).font("Helvetica").fillColor("#000000");
      if (carrierCostsList.length > 0) {
        doc.font("Helvetica-Bold").text("Carrier Costs:");
        doc.font("Helvetica");
        for (const c of carrierCostsList) {
          doc.text(`  ${c.carrierName || "Carrier"} (${c.costType || "N/A"}): ${fmt(n(c.amountPaid))} + HST ${fmt(n(c.hstPaid))}`);
        }
      }
      doc.text(`Total Carrier Cost: ${fmt(totalCarrierCost)} (HST: ${fmt(totalCarrierHst)})`);
      if (serviceCostsList.length > 0) {
        doc.font("Helvetica-Bold").text("Service Costs:");
        doc.font("Helvetica");
        for (const s of serviceCostsList) {
          doc.text(`  ${s.serviceType || "Service"}: ${fmt(n(s.amountPaid))} + HST ${fmt(n(s.hstPaid))}`);
        }
      }
      doc.text(`Total Service Cost: ${fmt(totalServiceCost)} (HST: ${fmt(totalServiceHst)})`);
      doc.text(`Processing Fee Cost: ${fmt(procFeeCost)}`);
      doc.moveDown();

      if (refund > 0) {
        doc.fontSize(12).font("Helvetica-Bold").fillColor("#92400e").text("REFUND");
        doc.fontSize(10).font("Helvetica").fillColor("#000000");
        doc.text(`Refund Amount: ${fmt(refund)}`);
        doc.text(`Reason: ${accounting?.refundReason || "N/A"}`);
        doc.moveDown();
      }

      doc.fontSize(12).font("Helvetica-Bold").fillColor("#1e40af").text("DEAL SUMMARY");
      doc.fontSize(10).font("Helvetica").fillColor("#000000");
      doc.text(`HST Surplus/Deficit: ${fmt(hstSurplus)}`);
      doc.text(`Processing Fee Profit: ${fmt(procFeeProfit)}`);
      doc.font("Helvetica-Bold").text(`Deal Profit: ${fmt(dealProfit)} (${dealProfitPct.toFixed(1)}%)`);
      doc.font("Helvetica");
      doc.moveDown();

      doc.fontSize(12).font("Helvetica-Bold").fillColor("#4338ca").text("COMMISSIONS");
      doc.fontSize(10).font("Helvetica").fillColor("#000000");
      if (accounting?.salesAgent) {
        doc.text(`Sales Agent: ${accounting.salesAgent} (${salesPct}% split)`);
        doc.text(`Sales Commission: ${fmt(salesCommission)} — ${accounting.salesCommissionPaid ? "PAID" : "UNPAID"}`);
      }
      if (accounting?.dispatchAgent) {
        doc.text(`Dispatch Agent: ${accounting.dispatchAgent}`);
        doc.text(`Dispatch Commission: ${fmt(dispatchFlat)} — ${accounting.dispatchCommissionPaid ? "PAID" : "UNPAID"}`);
      }

      doc.moveDown(2);
      doc.fontSize(8).fillColor("#999999").text(`Generated on ${new Date().toLocaleDateString("en-CA")} — Nitro Auto Transport`, { align: "center" });

      doc.end();
    } catch (error) {
      console.error("PDF generation error:", error);
      res.status(500).json({ error: "Failed to generate PDF" });
    }
  });

  app.get("/api/accounting/reconciliation-status", async (req, res) => {
    try {
      const allAccounting = await storage.getAllAccountingRecords();
      const statusMap: Record<string, boolean> = {};
      for (const a of allAccounting) {
        statusMap[a.orderId] = a.reconciled;
      }
      res.json(statusMap);
    } catch (error) {
      console.error("Get reconciliation status error:", error);
      res.status(500).json({ error: "Failed to fetch reconciliation status" });
    }
  });

  app.get("/api/accounting/reports", async (req, res) => {
    try {
      if (!(await hasPermission(req, "accounting"))) {
        return res.status(403).json({ error: "No permission" });
      }
      const [allData, allCarrierCosts, allServiceCosts] = await Promise.all([
        storage.getAllAccountingWithOrders(),
        storage.getAllCarrierCosts(),
        storage.getAllServiceCosts(),
      ]);

      const carrierByOrder = new Map<string, typeof allCarrierCosts>();
      for (const c of allCarrierCosts) {
        if (!carrierByOrder.has(c.orderId)) carrierByOrder.set(c.orderId, []);
        carrierByOrder.get(c.orderId)!.push(c);
      }
      const serviceByOrder = new Map<string, typeof allServiceCosts>();
      for (const s of allServiceCosts) {
        if (!serviceByOrder.has(s.orderId)) serviceByOrder.set(s.orderId, []);
        serviceByOrder.get(s.orderId)!.push(s);
      }

      const pf = (v: string | null | undefined) => parseFloat(v || "0") || 0;
      const results = allData.filter(({ order }) => (order as any).sentToAccounting).map(({ accounting, order }) => {
        const orderCarriers = carrierByOrder.get(order.id) || [];
        const orderServices = serviceByOrder.get(order.id) || [];
        const totalCarrierCost = orderCarriers.reduce((s, c) => s + pf(c.amountPaid), 0);
        const totalServiceCost = orderServices.reduce((s, c) => s + pf(c.amountPaid), 0);
        const saleRevenue = pf(accounting.saleRevenue);
        const procFeeCollected = pf(accounting.processingFeeCollected);
        const procFeeCost = pf(accounting.processingFeeCost);
        const hstCollected = pf(accounting.hstCollected);
        const totalCarrierHst = orderCarriers.reduce((s, c) => s + pf(c.hstPaid), 0);
        const totalServiceHst = orderServices.reduce((s, c) => s + pf(c.hstPaid), 0);
        const hstSurplus = hstCollected - totalCarrierHst - totalServiceHst;
        const procFeeProfit = procFeeCollected - procFeeCost;
        const refund = pf(accounting.refundAmount);
        const margin = saleRevenue - totalCarrierCost - totalServiceCost + procFeeProfit - refund + hstSurplus;
        const totalExpenses = totalCarrierCost + totalServiceCost;

        return {
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerName: order.name,
          pickupCity: order.pickupCity,
          dropoffCity: order.dropoffCity,
          status: order.status,
          createdAt: order.createdAt,
          salesAgent: accounting.salesAgent || "",
          dispatchAgent: accounting.dispatchAgent || "",
          deliveryMonth: accounting.deliveryMonth || "",
          reconciled: accounting.reconciled,
          revenue: saleRevenue,
          totalExpenses,
          margin,
          marginPct: saleRevenue > 0 ? (margin / saleRevenue) * 100 : 0,
          refund,
        };
      });
      res.json(results);
    } catch (error) {
      console.error("Reports error:", error);
      res.status(500).json({ error: "Failed to fetch reports" });
    }
  });

  app.put("/api/orders/:id/accounting", async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = upsertAccountingSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error });
      const accounting = await storage.upsertOrderAccounting(id, parsed.data);
      res.json(accounting);
    } catch (error) {
      console.error("Upsert accounting error:", error);
      res.status(500).json({ error: "Failed to save accounting data" });
    }
  });

  app.post("/api/orders/:id/carrier-costs", async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = insertCarrierCostSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error });
      const cost = await storage.addCarrierCost(id, parsed.data);
      broadcast("order-detail-updated", { orderId: id });
      res.json(cost);
    } catch (error) {
      console.error("Add carrier cost error:", error);
      res.status(500).json({ error: "Failed to add carrier cost" });
    }
  });

  app.patch("/api/carrier-costs/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const updated = await storage.updateCarrierCost(id, req.body);
      if (!updated) return res.status(404).json({ error: "Carrier cost not found" });
      broadcast("order-detail-updated", { orderId: (updated as any).orderId });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update carrier cost" });
    }
  });

  app.delete("/api/carrier-costs/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteCarrierCost(id);
      if (!deleted) return res.status(404).json({ error: "Carrier cost not found" });
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete carrier cost" });
    }
  });

  app.post("/api/orders/:id/service-costs", async (req, res) => {
    try {
      const { id } = req.params;
      const parsed = insertServiceCostSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error });
      const cost = await storage.addServiceCost(id, parsed.data);
      broadcast("order-detail-updated", { orderId: id });
      res.json(cost);
    } catch (error) {
      console.error("Add service cost error:", error);
      res.status(500).json({ error: "Failed to add service cost" });
    }
  });

  app.patch("/api/service-costs/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const updated = await storage.updateServiceCost(id, req.body);
      if (!updated) return res.status(404).json({ error: "Service cost not found" });
      broadcast("order-detail-updated", { orderId: (updated as any).orderId });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update service cost" });
    }
  });

  app.delete("/api/service-costs/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const deleted = await storage.deleteServiceCost(id);
      if (!deleted) return res.status(404).json({ error: "Service cost not found" });
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete service cost" });
    }
  });

  app.get("/api/orders/:id/shipment-legs", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const legs = await storage.getShipmentLegs(req.params.id);
      res.json(legs);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch shipment legs" });
    }
  });

  app.post("/api/orders/:id/shipment-legs", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const parsed = insertShipmentLegSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const leg = await storage.addShipmentLeg(req.params.id, parsed.data as any);
      broadcast("order-detail-updated", { orderId: req.params.id });
      res.json(leg);
    } catch (error) {
      res.status(500).json({ error: "Failed to add shipment leg" });
    }
  });

  app.patch("/api/shipment-legs/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const parsed = updateShipmentLegSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const leg = await storage.updateShipmentLeg(req.params.id, parsed.data as any);
      if (!leg) return res.status(404).json({ error: "Shipment leg not found" });
      broadcast("order-detail-updated", { orderId: (leg as any).orderId });
      res.json(leg);
    } catch (error) {
      res.status(500).json({ error: "Failed to update shipment leg" });
    }
  });

  app.delete("/api/shipment-legs/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const deleted = await storage.deleteShipmentLeg(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Shipment leg not found" });
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete shipment leg" });
    }
  });

  app.get("/api/orders/:id/vehicles", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const vehicles = await storage.getOrderVehicles(req.params.id);
      res.json(vehicles);
    } catch (error) {
      res.status(500).json({ error: "Failed to get vehicles" });
    }
  });

  app.post("/api/orders/:id/vehicles", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertOrderVehicleSchema.parse(req.body);
      const vehicle = await storage.addOrderVehicle(req.params.id, parsed);
      res.status(201).json(vehicle);
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid vehicle data", details: error.errors });
      res.status(500).json({ error: "Failed to add vehicle" });
    }
  });

  app.patch("/api/order-vehicles/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = updateOrderVehicleSchema.parse(req.body);
      const updated = await storage.updateOrderVehicle(req.params.id, parsed);
      if (!updated) return res.status(404).json({ error: "Vehicle not found" });
      broadcast("order-detail-updated", { orderId: (updated as any).orderId });
      res.json(updated);
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: "Invalid vehicle data", details: error.errors });
      res.status(500).json({ error: "Failed to update vehicle" });
    }
  });

  app.delete("/api/order-vehicles/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const deleted = await storage.deleteOrderVehicle(req.params.id);
      if (!deleted) return res.status(404).json({ error: "Vehicle not found" });
      broadcast("orders-updated");
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete vehicle" });
    }
  });

  app.post("/api/shipment-legs/:id/post-to-loadboard", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });

      const leg = await storage.getShipmentLeg(req.params.id);
      if (!leg) return res.status(404).json({ error: "Shipment leg not found" });

      const order = await storage.getOrder(leg.orderId);
      if (!order) return res.status(404).json({ error: "Order not found" });

      if (leg.loadboardPostId) {
        return res.status(409).json({ error: "This leg is already posted to the LoadBoard" });
      }

      if (!leg.originCity || !leg.destinationCity) {
        return res.status(400).json({ error: "Origin and destination cities are required" });
      }

      let vehicleName = [order.year, order.make, order.model].filter(Boolean).join(" ") || order.vehicleType || "Vehicle";
      let vehicleVin: string | null = null;

      if (leg.vehicleId) {
        const vehicle = await storage.getOrderVehicle(leg.vehicleId);
        if (vehicle) {
          vehicleName = [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || vehicle.vehicleType || vehicleName;
          vehicleVin = vehicle.vin || null;
        }
      }

      const transportType = leg.transportMode === "rail" ? "Rail" : leg.transportMode === "tow" ? "Tow" : leg.transportMode === "driveaway" ? "Driveaway" : "Open";

      const loadId = order.orderNumber + "-" + leg.legNumber;

      const loadData = {
        id: loadId,
        vehicleName,
        vin: vehicleVin,
        transportType,
        pickupLocation: leg.originCity,
        pickupDetails: "",
        dropoffLocation: leg.destinationCity,
        dropoffDetails: "",
        date: order.shipDate || new Date().toISOString(),
        rate: leg.legCost ? parseFloat(leg.legCost) : 0,
        status: "OPEN",
      };

      const loadboardUrl = process.env.LOADBOARD_URL || "https://freight-connect--aunsayyed.replit.app";
      const response = await fetch(`${loadboardUrl}/api/loads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(loadData),
      });

      if (!response.ok) {
        const errText = await response.text();
        console.error("LoadBoard post failed:", errText);
        return res.status(502).json({ error: "Failed to post to LoadBoard" });
      }

      const posted = await response.json();
      await storage.updateShipmentLeg(leg.id, { loadboardPostId: posted.id || "posted" });
      res.json({ success: true, loadboardPostId: posted.id });
    } catch (error) {
      console.error("Failed to post to loadboard:", error);
      res.status(500).json({ error: "Failed to post to loadboard" });
    }
  });

  app.delete("/api/shipment-legs/:id/loadboard-post", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });

      const leg = await storage.getShipmentLeg(req.params.id);
      if (!leg) return res.status(404).json({ error: "Shipment leg not found" });

      if (leg.loadboardPostId) {
        const loadboardUrl = process.env.LOADBOARD_URL || "https://freight-connect--aunsayyed.replit.app";
        try {
          await fetch(`${loadboardUrl}/api/loads/${leg.loadboardPostId}`, { method: "DELETE" });
        } catch (e) {
          console.error("Failed to delete from loadboard:", e);
        }
        await storage.updateShipmentLeg(leg.id, { loadboardPostId: null });
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Failed to remove loadboard post:", error);
      res.status(500).json({ error: "Failed to remove loadboard post" });
    }
  });

  app.patch("/api/orders/:id/service-type", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { serviceType } = req.body;
      if (!["terminal_to_terminal", "door_to_door"].includes(serviceType)) {
        return res.status(400).json({ error: "Invalid service type" });
      }
      const result = await storage.updateOrderServiceType(req.params.id, serviceType);
      if (!result) return res.status(404).json({ error: "Order not found" });
      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: req.params.id });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to update service type" });
    }
  });

  app.patch("/api/orders/:id/dispatch-stage", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { dispatchStage } = req.body;
      if (!["needs_dispatch", "planning", "picked_up", "delivered"].includes(dispatchStage)) {
        return res.status(400).json({ error: "Invalid dispatch stage" });
      }
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });
      const extraUpdates: any = {};
      if (dispatchStage === "picked_up") {
        extraUpdates.pickedUpAt = new Date();
        extraUpdates.status = "picked_up";
      } else if (dispatchStage === "delivered") {
        extraUpdates.deliveredAt = new Date();
        extraUpdates.status = "delivered";
      } else if (dispatchStage === "planning") {
        extraUpdates.status = "dispatched";
        extraUpdates.pickedUpAt = null;
        extraUpdates.deliveredAt = null;
      } else if (dispatchStage === "needs_dispatch") {
        extraUpdates.status = "accepted";
        extraUpdates.pickedUpAt = null;
        extraUpdates.deliveredAt = null;
      }
      const result = await storage.updateOrderDispatchStage(req.params.id, dispatchStage, extraUpdates);
      if (!result) return res.status(404).json({ error: "Order not found" });
      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: req.params.id });

      if (dispatchStage === "delivered" && (order as any).dealerId) {
        eventTracker.trackOrderDelivered({
          dealerId: (order as any).dealerId,
          orderId: req.params.id,
          metadata: { orderNumber: (order as any).orderNumber },
        }).catch(err => console.error("[HubSpot] Delivery tracking error:", err));

        // Schedule 96-hour auto-debit if dealer has a saved payment method
        (async () => {
          try {
            const { Pool } = await import("pg");
            const p2 = new Pool({ connectionString: process.env.DATABASE_URL });
            const dr = await p2.query(
              `SELECT stripe_payment_method_id FROM dealers WHERE id = $1`,
              [(order as any).dealerId]
            );
            const hasBankAccount = !!dr.rows[0]?.stripe_payment_method_id;
            if (hasBankAccount && (order as any).paymentStatus !== "paid") {
              const deliveredAt = new Date();
              const dayOfWeek = deliveredAt.getDay();
              let startTime = new Date(deliveredAt);
              if (dayOfWeek === 0) { startTime.setDate(startTime.getDate() + 1); startTime.setHours(9, 0, 0, 0); }
              else if (dayOfWeek === 6) { startTime.setDate(startTime.getDate() + 2); startTime.setHours(9, 0, 0, 0); }
              const scheduledAt = new Date(startTime.getTime() + 96 * 60 * 60 * 1000);
              await p2.query(
                `UPDATE orders SET scheduled_debit_at = $1, auto_debit_status = 'scheduled' WHERE id = $2 AND (auto_debit_status IS NULL OR auto_debit_status = 'failed')`,
                [scheduledAt, req.params.id]
              );
              console.log(`[AutoDebit] Scheduled debit for order ${(order as any).orderNumber} at ${scheduledAt.toISOString()}`);
            }
            p2.end();
          } catch (err: any) {
            console.error("[AutoDebit] Failed to schedule debit:", err.message);
          }
        })();
      }

      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to update dispatch stage" });
    }
  });

  app.patch("/api/orders/:id/send-to-accounting", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const order = await storage.getOrder(req.params.id);
      if (!order) return res.status(404).json({ error: "Order not found" });
      const result = await storage.updateOrderDispatchStage(req.params.id, order.dispatchStage || "delivered", { sentToAccounting: true });
      if (!result) return res.status(404).json({ error: "Order not found" });

      const existingCarrierCosts = await storage.getCarrierCosts(req.params.id);
      const existingServiceCosts = await storage.getServiceCosts(req.params.id);

      if (existingCarrierCosts.length === 0 && existingServiceCosts.length === 0) {
        const legs = await storage.getShipmentLegs(req.params.id);
        const modeToType: Record<string, string> = { truck: "Truck", rail: "Rail", driveaway: "Driveaway", tow: "Truck" };

        for (const leg of legs) {
          if (leg.carrierName || leg.legCost) {
            await storage.addCarrierCost(req.params.id, {
              carrierName: leg.carrierName || "",
              costType: modeToType[leg.transportMode || "truck"] || "Truck",
              amountPaid: leg.legCost || "0",
              hstPaid: "0",
            });
          }

          if (leg.terminalName && leg.terminalCost && Number(leg.terminalCost) > 0) {
            await storage.addServiceCost(req.params.id, {
              serviceType: "Parking/Storage",
              amountPaid: leg.terminalCost,
              hstPaid: "0",
            });
          }
        }
      }

      broadcast("orders-updated");
      broadcast("order-detail-updated", { orderId: req.params.id });
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to send to accounting" });
    }
  });

  app.post("/api/upload", async (req, res) => {
    try {
      const maxSize = 10 * 1024 * 1024;
      const chunks: Buffer[] = [];
      let totalSize = 0;
      req.on("data", (chunk) => {
        totalSize += chunk.length;
        if (totalSize > maxSize) {
          res.status(413).json({ error: "File too large (max 10MB)" });
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", async () => {
        if (res.headersSent) return;
        const buffer = Buffer.concat(chunks);
        const rawName = String(req.headers["x-filename"] || "file").replace(/[^a-zA-Z0-9._-]/g, "_");
        const ext = rawName.split(".").pop()?.toLowerCase() || "";
        const allowedExts = ["pdf", "jpg", "jpeg", "png"];
        if (!allowedExts.includes(ext)) {
          return res.status(400).json({ error: "Only PDF, JPG, PNG files allowed" });
        }
        const fileName = `${Date.now()}-${rawName}`;
        const fs = await import("fs");
        const pathMod = await import("path");
        const uploadDir = pathMod.join(process.cwd(), "uploads");
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
        const filePath = pathMod.join(uploadDir, fileName);
        fs.writeFileSync(filePath, buffer);
        res.json({ url: `/uploads/${fileName}` });
      });
    } catch (error) {
      console.error("Upload error:", error);
      res.status(500).json({ error: "Failed to upload file" });
    }
  });

  // ===== AUTH ROUTES =====
  app.post("/api/auth/login", async (req, res) => {
    try {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: "Invalid email or password" });
      }
      const { email, password } = parsed.data;
      const user = await storage.getStaffUserByEmail(email);
      if (!user || !user.active) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      const valid = await verifyPassword(password, user.passwordHash);
      if (!valid) {
        return res.status(401).json({ error: "Invalid email or password" });
      }
      req.session.staffUserId = user.id;
      req.session.staffUserRole = user.role;
      req.session.staffUserName = user.name;
      req.session.staffUserEmail = user.email;
      (req.session as any).staffUserPermissions = user.permissions || [];
      res.json({ id: user.id, email: user.email, name: user.name, role: user.role, permissions: user.permissions || [] });
    } catch (error) {
      console.error("Login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy((err) => {
      if (err) return res.status(500).json({ error: "Logout failed" });
      res.clearCookie("connect.sid");
      res.json({ success: true });
    });
  });

  app.get("/api/auth/me", async (req, res) => {
    if (!req.session.staffUserId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    const freshUser = await storage.getStaffUser(req.session.staffUserId);
    const permissions = freshUser?.permissions || (req.session as any).staffUserPermissions || [];
    res.json({
      id: req.session.staffUserId,
      role: req.session.staffUserRole,
      name: req.session.staffUserName,
      email: req.session.staffUserEmail,
      permissions,
      phone: freshUser?.phone || null,
    });
  });

  app.patch("/api/auth/account", async (req, res) => {
    if (!req.session.staffUserId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    try {
      const userId = req.session.staffUserId;
      const { currentPassword, newPassword, phone } = req.body;
      const updates: any = {};

      if (newPassword) {
        if (!currentPassword) {
          return res.status(400).json({ error: "Current password is required to change password" });
        }
        const user = await storage.getStaffUser(userId);
        if (!user) return res.status(404).json({ error: "User not found" });
        const valid = await verifyPassword(currentPassword, user.passwordHash);
        if (!valid) {
          return res.status(403).json({ error: "Current password is incorrect" });
        }
        updates.passwordHash = await hashPassword(newPassword);
      }

      if (phone !== undefined) {
        updates.phone = phone;
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: "No changes provided" });
      }

      const updated = await storage.updateStaffUser(userId, updates);
      if (!updated) return res.status(404).json({ error: "User not found" });
      res.json({ success: true, phone: updated.phone || null });
    } catch (error) {
      res.status(500).json({ error: "Failed to update account" });
    }
  });

  // ===== STAFF AGENTS LIST (for dropdowns - admin/accountant/dispatch) =====
  app.get("/api/staff-agents", async (req, res) => {
    if (!req.session.staffUserId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    try {
      const users = await storage.getAllStaffUsers();
      res.json(users.map(u => ({ id: u.id, name: u.name, email: u.email, role: u.role })));
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch agents" });
    }
  });

  // ===== STAFF USER MANAGEMENT (admin only) =====
  app.get("/api/staff-users", async (req, res) => {
    if (!req.session.staffUserId || !(await hasPermission(req, "users"))) {
      return res.status(403).json({ error: "Access denied" });
    }
    try {
      const users = await storage.getAllStaffUsers();
      res.json(users.map(u => ({ id: u.id, email: u.email, name: u.name, role: u.role, active: u.active, permissions: u.permissions || [], createdAt: u.createdAt })));
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  app.post("/api/staff-users", async (req, res) => {
    if (!req.session.staffUserId || !(await hasPermission(req, "users"))) {
      return res.status(403).json({ error: "Access denied" });
    }
    try {
      const parsed = insertStaffUserSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.errors[0]?.message || "Invalid data" });
      }
      const existing = await storage.getStaffUserByEmail(parsed.data.email);
      if (existing) {
        return res.status(409).json({ error: "User with this email already exists" });
      }
      const hash = await hashPassword(parsed.data.password);
      const permissions = Array.isArray(req.body.permissions) ? req.body.permissions : [];
      const user = await storage.createStaffUser({
        email: parsed.data.email,
        passwordHash: hash,
        name: parsed.data.name,
        role: parsed.data.role,
        permissions,
      });
      res.json({ id: user.id, email: user.email, name: user.name, role: user.role, active: user.active, permissions: user.permissions || [] });
    } catch (error) {
      console.error("Create user error:", error);
      res.status(500).json({ error: "Failed to create user" });
    }
  });

  app.patch("/api/staff-users/:id", async (req, res) => {
    if (!req.session.staffUserId || !(await hasPermission(req, "users"))) {
      return res.status(403).json({ error: "Access denied" });
    }
    try {
      const { id } = req.params;
      const updates: any = {};
      if (req.body.name) updates.name = req.body.name;
      if (req.body.role) updates.role = req.body.role;
      if (req.body.active !== undefined) updates.active = req.body.active;
      if (req.body.password) updates.passwordHash = await hashPassword(req.body.password);
      if (Array.isArray(req.body.permissions)) updates.permissions = req.body.permissions;
      const user = await storage.updateStaffUser(id, updates);
      if (!user) return res.status(404).json({ error: "User not found" });
      res.json({ id: user.id, email: user.email, name: user.name, role: user.role, active: user.active, permissions: user.permissions || [] });
    } catch (error) {
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  app.delete("/api/staff-users/:id", async (req, res) => {
    if (!req.session.staffUserId || !(await hasPermission(req, "users"))) {
      return res.status(403).json({ error: "Access denied" });
    }
    try {
      const { id } = req.params;
      if (id === req.session.staffUserId) {
        return res.status(400).json({ error: "Cannot delete your own account" });
      }
      const deleted = await storage.deleteStaffUser(id);
      if (!deleted) return res.status(404).json({ error: "User not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete user" });
    }
  });

  // ===== COMMISSION DATA FOR USERS =====
  app.get("/api/commissions/my", async (req, res) => {
    if (!req.session.staffUserId) {
      return res.status(401).json({ error: "Not authenticated" });
    }
    try {
      const allData = await storage.getAllAccountingWithOrders();
      let userName = req.session.staffUserName || "";
      let userEmail = req.session.staffUserEmail || "";

      const viewUserId = req.query.userId as string | undefined;
      if (viewUserId && viewUserId !== "me") {
        if (!(await hasPermission(req, "users"))) {
          return res.status(403).json({ error: "Only users with management access can view other users' commissions" });
        }
        if (viewUserId === "all") {
          userName = "__ALL__";
          userEmail = "__ALL__";
        } else {
          const targetUser = await storage.getStaffUser(viewUserId);
          if (!targetUser) return res.status(404).json({ error: "User not found" });
          userName = targetUser.name;
          userEmail = targetUser.email;
        }
      }

      const showAll = userName === "__ALL__";
      const num = (v: string | null | undefined) => { if (!v) return 0; const n = Number(v); return isNaN(n) ? 0 : n; };

      const commissionResults = [];
      for (const { accounting, order } of allData) {
        if (!order.sentToAccounting) continue;

        const salesMatch = showAll || (accounting.salesAgent && (
          accounting.salesAgent.toLowerCase() === userName.toLowerCase() ||
          accounting.salesAgent.toLowerCase() === userEmail.toLowerCase()
        ));
        const dispatchMatch = showAll || (accounting.dispatchAgent && (
          accounting.dispatchAgent.toLowerCase() === userName.toLowerCase() ||
          accounting.dispatchAgent.toLowerCase() === userEmail.toLowerCase()
        ));
        if (!salesMatch && !dispatchMatch) continue;

        const carrierCostsList = await storage.getCarrierCosts(order.id);
        const serviceCostsList = await storage.getServiceCosts(order.id);
        const saleAmount = num(accounting.saleRevenue);
        const hstCollected = num(accounting.hstCollected);
        const procFeeCollected = num(accounting.processingFeeCollected);
        const procFeeCost = num(accounting.processingFeeCost);
        const totalCarrierCost = carrierCostsList.reduce((s, c) => s + num(c.amountPaid), 0);
        const totalCarrierHst = carrierCostsList.reduce((s, c) => s + num(c.hstPaid), 0);
        const totalServiceCost = serviceCostsList.reduce((s, c) => s + num(c.amountPaid), 0);
        const totalServiceHst = serviceCostsList.reduce((s, c) => s + num(c.hstPaid), 0);
        const hstSurplus = hstCollected - totalCarrierHst - totalServiceHst;
        const procFeeProfit = procFeeCollected - procFeeCost;
        const refund = num(accounting.refundAmount);
        const dealProfit = saleAmount - totalCarrierCost - totalServiceCost + procFeeProfit - refund + hstSurplus;

        const salesPct = num(accounting.salesAgentSplitPct);
        const salesCommissionAmount = dealProfit > 0 ? (salesPct / 100) * dealProfit : 0;

        commissionResults.push({
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerName: order.name,
          pickupCity: order.pickupCity,
          dropoffCity: order.dropoffCity,
          deliveredAt: order.deliveredAt,
          deliveryMonth: accounting.deliveryMonth,
          revenueCollectedMonth: accounting.revenueCollectedMonth,
          salesAgent: accounting.salesAgent,
          salesAgentSplitPct: accounting.salesAgentSplitPct,
          salesCommissionAmount: salesCommissionAmount.toFixed(2),
          salesCommissionPaid: accounting.salesCommissionPaid,
          dispatchAgent: accounting.dispatchAgent,
          dispatchAgentSplitFlat: accounting.dispatchAgentSplitFlat,
          dispatchCommissionPaid: accounting.dispatchCommissionPaid,
          saleRevenue: accounting.saleRevenue,
          dealProfit: dealProfit.toFixed(2),
        });
      }
      res.json(commissionResults);
    } catch (error) {
      console.error("Commission fetch error:", error);
      res.status(500).json({ error: "Failed to fetch commissions" });
    }
  });

  app.patch("/api/commissions/:orderId/paid", async (req, res) => {
    if (!req.session.staffUserId || !(await hasPermission(req, "users"))) {
      return res.status(403).json({ error: "Access denied" });
    }
    try {
      const { orderId } = req.params;
      const { salesCommissionPaid, dispatchCommissionPaid } = req.body;
      const updates: any = {};
      if (salesCommissionPaid !== undefined) updates.salesCommissionPaid = salesCommissionPaid;
      if (dispatchCommissionPaid !== undefined) updates.dispatchCommissionPaid = dispatchCommissionPaid;
      const result = await storage.upsertOrderAccounting(orderId, updates);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to update commission status" });
    }
  });

  app.get("/api/tracking", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const entries = await storage.getTrackingEntries();
      res.json(entries);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch tracking entries" });
    }
  });

  app.post("/api/tracking", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const { orderNumber, vinLast6, status, expectedPickupDate, expectedDeliveryDate, notes } = req.body;
      if (!orderNumber || !vinLast6) return res.status(400).json({ error: "Order number and last 6 of VIN are required" });
      if (vinLast6.length !== 6) return res.status(400).json({ error: "VIN must be exactly 6 characters" });
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      const entry = await storage.createTrackingEntry({
        orderNumber,
        vinLast6,
        status: status || "scheduled",
        expectedPickupDate,
        expectedDeliveryDate,
        notes,
        updatedBy: staffUser?.name || "Staff",
      });
      res.json(entry);
    } catch (error) {
      res.status(500).json({ error: "Failed to create tracking entry" });
    }
  });

  app.patch("/api/tracking/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const { status, expectedPickupDate, expectedDeliveryDate, notes, vinLast6 } = req.body;
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      const entry = await storage.updateTrackingEntry(req.params.id, {
        ...(status !== undefined ? { status } : {}),
        ...(expectedPickupDate !== undefined ? { expectedPickupDate } : {}),
        ...(expectedDeliveryDate !== undefined ? { expectedDeliveryDate } : {}),
        ...(notes !== undefined ? { notes } : {}),
        ...(vinLast6 !== undefined ? { vinLast6 } : {}),
        updatedBy: staffUser?.name || "Staff",
      });
      if (!entry) return res.status(404).json({ error: "Tracking entry not found" });
      res.json(entry);
    } catch (error) {
      res.status(500).json({ error: "Failed to update tracking entry" });
    }
  });

  app.delete("/api/tracking/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dispatch"))) return res.status(403).json({ error: "Insufficient permissions" });
      const success = await storage.deleteTrackingEntry(req.params.id);
      if (!success) return res.status(404).json({ error: "Tracking entry not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete tracking entry" });
    }
  });

  app.post("/api/tracking/lookup", async (req, res) => {
    try {
      const { orderNumber, vinLast6 } = req.body;
      if (!orderNumber || !vinLast6) return res.status(400).json({ error: "Order number and last 6 of VIN are required" });
      if (vinLast6.length !== 6) return res.status(400).json({ error: "VIN must be exactly 6 characters" });
      const entry = await storage.lookupTracking(orderNumber, vinLast6);
      if (!entry) return res.status(404).json({ error: "No tracking information found for this order and VIN combination" });
      const { updatedBy, createdAt, ...publicData } = entry;
      res.json(publicData);
    } catch (error) {
      res.status(500).json({ error: "Failed to lookup tracking" });
    }
  });

  app.get("/api/campaigns", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "marketing"))) return res.status(403).json({ error: "Insufficient permissions" });
      const result = await storage.getCampaigns();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaigns" });
    }
  });

  app.post("/api/campaigns", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "marketing"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertCampaignSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const campaign = await storage.createCampaign(parsed.data as any);
      res.json(campaign);
    } catch (error) {
      res.status(500).json({ error: "Failed to create campaign" });
    }
  });

  app.patch("/api/campaigns/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "marketing"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = updateCampaignSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const updated = await storage.updateCampaign(req.params.id, parsed.data as any);
      if (!updated) return res.status(404).json({ error: "Campaign not found" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update campaign" });
    }
  });

  app.delete("/api/campaigns/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "marketing"))) return res.status(403).json({ error: "Insufficient permissions" });
      const success = await storage.deleteCampaign(req.params.id);
      if (!success) return res.status(404).json({ error: "Campaign not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete campaign" });
    }
  });

  app.get("/api/marketing/sources", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "marketing"))) return res.status(403).json({ error: "Insufficient permissions" });
      const allLeads = await storage.getLeads();
      const allOrders = await storage.getOrders();

      const sourceMap: Record<string, { leads: number; conversions: number; revenue: number }> = {};

      for (const lead of allLeads) {
        const src = lead.source || "Unknown";
        if (!sourceMap[src]) sourceMap[src] = { leads: 0, conversions: 0, revenue: 0 };
        sourceMap[src].leads++;
        if (lead.convertedOrderId) sourceMap[src].conversions++;
      }

      for (const order of allOrders) {
        const src = order.dealSource || "Unknown";
        if (!sourceMap[src]) sourceMap[src] = { leads: 0, conversions: 0, revenue: 0 };
        if (!order.convertedLeadId) {
          sourceMap[src].leads++;
          if (order.status !== "quote" && order.status !== "disqualified") sourceMap[src].conversions++;
        }
        if (order.status === "delivered" || order.status === "dispatched" || order.status === "accepted" || order.status === "placed") {
          sourceMap[src].revenue += parseFloat(order.total || "0");
        }
      }

      const sources = Object.entries(sourceMap).map(([name, data]) => ({ name, ...data }));
      res.json(sources);
    } catch (error) {
      res.status(500).json({ error: "Failed to get marketing sources" });
    }
  });

  app.get("/api/marketing/campaign-stats/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "marketing"))) return res.status(403).json({ error: "Insufficient permissions" });
      const campaign = await storage.getCampaign(req.params.id);
      if (!campaign) return res.status(404).json({ error: "Campaign not found" });

      const allLeads = await storage.getLeads();
      const allOrders = await storage.getOrders();
      const startDate = new Date(campaign.startDate);
      const endDate = new Date(campaign.endDate);
      endDate.setHours(23, 59, 59, 999);
      const src = campaign.sourceCategory.toLowerCase();

      let totalLeads = 0;
      let totalConversions = 0;

      for (const lead of allLeads) {
        if ((lead.source || "").toLowerCase() !== src) continue;
        const created = new Date(lead.createdAt);
        if (created >= startDate && created <= endDate) {
          totalLeads++;
          if (lead.convertedOrderId) totalConversions++;
        }
      }

      for (const order of allOrders) {
        if ((order.dealSource || "").toLowerCase() !== src) continue;
        if (order.convertedLeadId) continue;
        const created = new Date(order.createdAt);
        if (created >= startDate && created <= endDate) {
          totalLeads++;
          if (order.status !== "quote" && order.status !== "disqualified") totalConversions++;
        }
      }

      const amountSpent = parseFloat(campaign.amountSpent || "0");
      const costPerAcquisition = totalConversions > 0 ? amountSpent / totalConversions : 0;

      res.json({ totalLeads, totalConversions, amountSpent, costPerAcquisition });
    } catch (error) {
      res.status(500).json({ error: "Failed to get campaign stats" });
    }
  });

  app.get("/api/claims", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "claims"))) return res.status(403).json({ error: "Insufficient permissions" });
      const result = await storage.getClaims();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to get claims" });
    }
  });

  app.post("/api/claims", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "claims"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertClaimSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const order = await storage.getOrder(parsed.data.orderId);
      if (!order) return res.status(404).json({ error: "Order not found" });
      const claim = await storage.createClaim({ ...parsed.data, orderNumber: order.orderNumber } as any);
      res.json(claim);
    } catch (error) {
      res.status(500).json({ error: "Failed to create claim" });
    }
  });

  app.patch("/api/claims/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "claims"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = updateClaimSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const updated = await storage.updateClaim(req.params.id, parsed.data as any);
      if (!updated) return res.status(404).json({ error: "Claim not found" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update claim" });
    }
  });

  app.delete("/api/claims/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "claims"))) return res.status(403).json({ error: "Insufficient permissions" });
      const success = await storage.deleteClaim(req.params.id);
      if (!success) return res.status(404).json({ error: "Claim not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete claim" });
    }
  });

  // Dealer management endpoints
  app.post("/api/dealer/signup", async (req, res) => {
    try {
      const { dealershipName, contactName, email, phone, address, city, province, postalCode, dealerType, shippingVolume } = req.body;
      if (!dealershipName || !contactName || !email || !phone || !dealerType) {
        return res.status(400).json({ error: "Missing required fields" });
      }
      const dealer = await storage.createDealer({
        companyName: dealershipName,
        contactPerson: contactName,
        email,
        phone,
        address: address || undefined,
        city: city || undefined,
        province: province || undefined,
        postalCode: postalCode || undefined,
        dealerLicence: dealerType,
        notes: `Shipping volume: ${shippingVolume || "not specified"} vehicles/month. Signed up via Haul.VIN portal.`,
      } as any);
      res.json({ success: true, id: dealer.id });
    } catch (error: any) {
      console.error("Dealer signup error:", error);
      res.status(500).json({ error: "Signup failed. Please try again." });
    }
  });

  app.post("/api/dealer/login", async (req, res) => {
    try {
      const { email, password, twoFactorCode } = req.body;
      if (!email || !password) return res.status(400).json({ error: "Email and password required" });

      const allDealers = await storage.getDealers();
      const dealer = allDealers.find((d: any) => d.email?.toLowerCase() === email.toLowerCase());
      if (!dealer) return res.status(401).json({ error: "Invalid email or password" });

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const passResult = await p.query("SELECT dealer_password, is_super_admin FROM dealers WHERE id = $1", [dealer.id]);
      const storedPassword = passResult.rows[0]?.dealer_password;
      const isSuperAdmin = !!passResult.rows[0]?.is_super_admin;
      p.end();

      if (!storedPassword) return res.status(401).json({ error: "Account not yet activated. Contact support." });

      const bcrypt = await import("bcryptjs");
      const valid = await bcrypt.default.compare(password, storedPassword);
      if (!valid) return res.status(401).json({ error: "Invalid email or password" });

      // ── Super admin: skip 2FA entirely ────────────────────────────────────
      const sess = req.session as any;
      if (isSuperAdmin) {
        sess.dealerUserId  = dealer.id;
        sess.dealerEmail   = dealer.email;
        sess.dealerName    = dealer.companyName;
        sess.isSuperAdmin  = true;
        sess.superAdminId  = dealer.id;
        return res.json({ success: true, dealerName: dealer.companyName, isSuperAdmin: true });
      }

      // ── 2FA: check 3-hour verified window ──────────────────────────────────
      const THREE_HOURS = 3 * 60 * 60 * 1000;
      const lastVerified: number | undefined = sess.dealer2faVerifiedAt;
      const sameDealer = sess.dealer2faVerifiedForId === dealer.id;
      const withinWindow = lastVerified && sameDealer && (Date.now() - lastVerified < THREE_HOURS);

      if (withinWindow) {
        // ── Trusted session — skip 2FA ────────────────────────────────────
        sess.dealerUserId  = dealer.id;
        sess.dealerEmail   = dealer.email;
        sess.dealerName    = dealer.companyName;
        sess.isSuperAdmin  = isSuperAdmin;
        sess.superAdminId  = isSuperAdmin ? dealer.id : undefined;
        eventTracker.trackLogin({ dealerId: dealer.id, ipAddress: req.ip, userAgent: req.headers["user-agent"], success: true })
          .catch((err: any) => console.error("[HubSpot] Login tracking error:", err));
        return res.json({ success: true, dealerName: dealer.companyName, isSuperAdmin });
      }

      // ── 2FA code submitted — verify it ───────────────────────────────────
      if (twoFactorCode) {
        const storedCode: string | undefined   = sess.dealer2faCode;
        const codeExpiry: number | undefined   = sess.dealer2faCodeExpiry;
        const pendingEmail: string | undefined = sess.dealer2faPendingEmail;

        if (!storedCode || !codeExpiry || !pendingEmail) {
          return res.status(400).json({ error: "No verification code found. Please request a new one." });
        }
        if (pendingEmail.toLowerCase() !== email.toLowerCase()) {
          return res.status(400).json({ error: "Email mismatch. Please restart login." });
        }
        if (Date.now() > codeExpiry) {
          delete sess.dealer2faCode;
          delete sess.dealer2faCodeExpiry;
          delete sess.dealer2faPendingEmail;
          return res.status(400).json({ error: "Verification code has expired. Please sign in again." });
        }
        if (twoFactorCode.toString().trim() !== storedCode) {
          return res.status(401).json({ error: "Incorrect verification code. Please try again." });
        }

        // Code is valid — complete login
        delete sess.dealer2faCode;
        delete sess.dealer2faCodeExpiry;
        delete sess.dealer2faPendingEmail;

        sess.dealerUserId           = dealer.id;
        sess.dealerEmail            = dealer.email;
        sess.dealerName             = dealer.companyName;
        sess.isSuperAdmin           = isSuperAdmin;
        sess.superAdminId           = isSuperAdmin ? dealer.id : undefined;
        sess.dealer2faVerifiedAt    = Date.now();
        sess.dealer2faVerifiedForId = dealer.id;

        eventTracker.trackLogin({ dealerId: dealer.id, ipAddress: req.ip, userAgent: req.headers["user-agent"], success: true })
          .catch((err: any) => console.error("[HubSpot] Login tracking error:", err));
        return res.json({ success: true, dealerName: dealer.companyName, isSuperAdmin });
      }

      // ── No code yet — generate and email one ─────────────────────────────
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      sess.dealer2faCode        = code;
      sess.dealer2faCodeExpiry  = Date.now() + 10 * 60 * 1000; // 10 minutes
      sess.dealer2faPendingEmail = email.toLowerCase();

      try {
        const { client, fromEmail } = await getUncachableResendClient();
        await client.emails.send({
          from: fromEmail,
          to: dealer.email,
          subject: "Your Haul.VIN Verification Code",
          html: `
            <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;background:#0B1929;border-radius:16px;overflow:hidden;">
              <div style="background:#0B1929;padding:32px 32px 20px;text-align:center;">
                <img src="https://haul.vin/haulvin-logo.png" alt="Haul.VIN" style="height:48px;" />
              </div>
              <div style="background:#0f2035;padding:28px 32px 32px;">
                <h2 style="color:#ffffff;margin:0 0 8px;font-size:20px;">Verification Code</h2>
                <p style="color:#94a3b8;margin:0 0 24px;font-size:14px;">Use the code below to complete your sign-in. It expires in 10 minutes.</p>
                <div style="background:#0B1929;border:2px solid #06B6D4;border-radius:12px;padding:24px;text-align:center;margin-bottom:24px;">
                  <span style="font-size:40px;font-weight:900;letter-spacing:10px;color:#06B6D4;font-family:monospace;">${code}</span>
                </div>
                <p style="color:#64748b;font-size:12px;margin:0;">If you didn't attempt to sign in, please ignore this email. Your account remains secure.</p>
              </div>
              <div style="background:#0B1929;padding:16px 32px;text-align:center;border-top:1px solid #1e3a5f;">
                <p style="color:#475569;font-size:11px;margin:0;">Haul.VIN · Nitro Technologies Inc.</p>
              </div>
            </div>
          `,
        });
      } catch (emailErr) {
        console.error("[2FA] Failed to send email:", emailErr);
        return res.status(500).json({ error: "Failed to send verification code. Please try again." });
      }

      return res.status(200).json({ requiresTwoFactor: true });
    } catch (error: any) {
      console.error("Dealer login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.get("/api/dealer/me", async (req, res) => {
    const sess = req.session as any;
    const dealerId = sess?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    res.json({
      dealerId,
      dealerEmail: sess.dealerEmail,
      dealerName: sess.dealerName,
      isSuperAdmin: !!sess.isSuperAdmin,
      impersonating: sess.isSuperAdmin && sess.dealerUserId !== sess.superAdminId
        ? { dealerId: sess.dealerUserId, dealerName: sess.dealerName }
        : null,
    });
  });

  // ── Super Admin: list all dealers ─────────────────────────────────────────
  app.get("/api/superadmin/dealers", async (req, res) => {
    const sess = req.session as any;
    if (!sess.isSuperAdmin) return res.status(403).json({ error: "Forbidden" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(`
        SELECT d.id, d.company_name, d.email, d.status, d.city, d.province,
               d.contact_person,
               (SELECT COUNT(*) FROM orders o WHERE o.dealer_id = d.id) as order_count,
               (SELECT COUNT(*) FROM orders o WHERE o.dealer_id = d.id AND o.status NOT IN ('delivered','cancelled')) as active_orders,
               (d.dealer_password IS NOT NULL) as has_portal_access
        FROM dealers d
        WHERE d.is_super_admin IS NOT TRUE
          AND d.dealer_password IS NOT NULL
        ORDER BY d.company_name ASC
      `);
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        companyName: r.company_name,
        email: r.email,
        status: r.status,
        city: r.city,
        province: r.province,
        contactPerson: r.contact_person,
        orderCount: parseInt(r.order_count) || 0,
        activeOrders: parseInt(r.active_orders) || 0,
        hasPortalAccess: r.has_portal_access,
      })));
    } catch (e: any) {
      res.status(500).json({ error: "Failed to list dealers" });
    }
  });

  // ── Super Admin: enter a dealer's account ─────────────────────────────────
  app.post("/api/superadmin/enter/:dealerId", async (req, res) => {
    const sess = req.session as any;
    if (!sess.isSuperAdmin) return res.status(403).json({ error: "Forbidden" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query("SELECT id, company_name, email FROM dealers WHERE id = $1 AND is_super_admin IS NOT TRUE", [req.params.dealerId]);
      p.end();
      if (!result.rows[0]) return res.status(404).json({ error: "Dealer not found" });
      const d = result.rows[0];
      sess.dealerUserId = d.id;
      sess.dealerEmail  = d.email;
      sess.dealerName   = d.company_name;
      res.json({ success: true, dealerName: d.company_name });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to enter account" });
    }
  });

  // ── Super Admin: exit impersonation back to own account ───────────────────
  app.post("/api/superadmin/exit", async (req, res) => {
    const sess = req.session as any;
    if (!sess.isSuperAdmin || !sess.superAdminId) return res.status(403).json({ error: "Forbidden" });
    const { Pool } = await import("pg");
    const p = new Pool({ connectionString: process.env.DATABASE_URL });
    const result = await p.query("SELECT id, company_name, email FROM dealers WHERE id = $1", [sess.superAdminId]);
    p.end();
    if (result.rows[0]) {
      sess.dealerUserId = result.rows[0].id;
      sess.dealerEmail  = result.rows[0].email;
      sess.dealerName   = result.rows[0].company_name;
    }
    res.json({ success: true });
  });

  // ── Super Admin: delete an order ──────────────────────────────────────────
  app.delete("/api/superadmin/orders/:orderId", async (req, res) => {
    const sess = req.session as any;
    if (!sess.isSuperAdmin) return res.status(403).json({ error: "Forbidden" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("DELETE FROM orders WHERE id = $1", [req.params.orderId]);
      p.end();
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to delete order" });
    }
  });

  // ── Super Admin: pause / resume payment on an order ──────────────────────
  app.patch("/api/superadmin/orders/:orderId/payment-stopped", async (req, res) => {
    const sess = req.session as any;
    if (!sess.isSuperAdmin) return res.status(403).json({ error: "Forbidden" });
    const { stopped } = req.body; // boolean
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("UPDATE orders SET payment_stopped = $1 WHERE id = $2", [!!stopped, req.params.orderId]);
      p.end();
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: "Failed to update payment status" });
    }
  });

  // ── Super Admin: Traction dashboard data ─────────────────────────────────
  app.get("/api/superadmin/traction", async (req, res) => {
    const sess = req.session as any;
    if (!sess.isSuperAdmin) return res.status(403).json({ error: "Forbidden" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const [stats, logins, orders, billing] = await Promise.all([
        // Platform stats — dealer portal only
        p.query(`
          SELECT
            (SELECT COUNT(*) FROM dealers WHERE is_super_admin IS NOT TRUE AND dealer_password IS NOT NULL) as total_dealers,
            (SELECT COUNT(*) FROM orders o JOIN dealers d ON d.id::text = o.dealer_id::text WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE) as total_orders,
            (SELECT COUNT(*) FROM orders o JOIN dealers d ON d.id::text = o.dealer_id::text WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE AND o.status NOT IN ('delivered','cancelled')) as active_orders,
            (SELECT COUNT(*) FROM orders o JOIN dealers d ON d.id::text = o.dealer_id::text WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE AND (o.status = 'pending' OR o.dealer_approved = FALSE)) as pending_quotes,
            (SELECT COALESCE(SUM(oa.amount_received),0) FROM order_accounting oa JOIN orders o ON o.id::text = oa.order_id::text JOIN dealers d ON d.id::text = o.dealer_id::text WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE) as total_received,
            (SELECT COALESCE(SUM(oa.revenue),0) FROM order_accounting oa JOIN orders o ON o.id::text = oa.order_id::text JOIN dealers d ON d.id::text = o.dealer_id::text WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE) as total_revenue,
            (SELECT COUNT(*) FROM dealer_login_sessions ls JOIN dealers d ON d.id::text = ls.dealer_id::text WHERE ls.success = TRUE AND ls.logged_in_at > NOW() - INTERVAL '7 days' AND d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE) as logins_7d,
            (SELECT COUNT(DISTINCT ls.dealer_id) FROM dealer_login_sessions ls JOIN dealers d ON d.id::text = ls.dealer_id::text WHERE ls.success = TRUE AND ls.logged_in_at > NOW() - INTERVAL '7 days' AND d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE) as active_dealers_7d
        `),

        // Login history — dealer portal accounts only, last 200
        p.query(`
          SELECT ls.id, ls.dealer_id, d.company_name, ls.ip_address, ls.user_agent,
                 ls.success, ls.failure_reason, ls.logged_in_at, ls.logged_out_at
          FROM dealer_login_sessions ls
          JOIN dealers d ON d.id::text = ls.dealer_id::text
          WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE
          ORDER BY ls.logged_in_at DESC
          LIMIT 200
        `),

        // All orders — dealer portal accounts only
        p.query(`
          SELECT o.id, o.order_number, o.status, o.created_at,
                 o.year, o.make, o.model, o.vin,
                 o.pickup_city, o.dropoff_city, o.vehicle_type,
                 o.subtotal, o.total, o.dealer_approved, o.payment_stopped,
                 d.company_name as dealer_name, d.email as dealer_email,
                 oa.revenue, oa.amount_received, oa.payment_method,
                 oa.sales_agent, oa.dispatch_agent, oa.reconciled,
                 oa.delivery_month, oa.revenue_collected_month
          FROM orders o
          JOIN dealers d ON d.id::text = o.dealer_id::text
          LEFT JOIN order_accounting oa ON oa.order_id::text = o.id::text
          WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE
          ORDER BY o.created_at DESC
          LIMIT 500
        `),

        // Billing — dealer portal accounts only
        p.query(`
          SELECT oa.id, oa.order_id, oa.revenue, oa.sale_revenue, oa.hst_collected,
                 oa.processing_fee_collected, oa.payment_method, oa.amount_received,
                 oa.sales_agent, oa.dispatch_agent, oa.reconciled,
                 oa.delivery_month, oa.revenue_collected_month,
                 oa.refund_amount, oa.refund_reason,
                 o.order_number, o.status as order_status, o.created_at,
                 o.year, o.make, o.model, o.pickup_city, o.dropoff_city,
                 d.company_name as dealer_name
          FROM order_accounting oa
          JOIN orders o ON o.id::text = oa.order_id::text
          JOIN dealers d ON d.id::text = o.dealer_id::text
          WHERE d.dealer_password IS NOT NULL AND d.is_super_admin IS NOT TRUE
          ORDER BY o.created_at DESC
          LIMIT 300
        `),
      ]);

      p.end();

      const s = stats.rows[0];
      res.json({
        stats: {
          totalDealers: parseInt(s.total_dealers) || 0,
          totalOrders: parseInt(s.total_orders) || 0,
          activeOrders: parseInt(s.active_orders) || 0,
          pendingQuotes: parseInt(s.pending_quotes) || 0,
          totalReceived: parseFloat(s.total_received) || 0,
          totalRevenue: parseFloat(s.total_revenue) || 0,
          logins7d: parseInt(s.logins_7d) || 0,
          activeDealers7d: parseInt(s.active_dealers_7d) || 0,
        },
        logins: logins.rows.map((r: any) => ({
          id: r.id,
          dealerName: r.company_name || "Unknown",
          dealerId: r.dealer_id,
          ipAddress: r.ip_address,
          userAgent: r.user_agent,
          success: r.success,
          failureReason: r.failure_reason,
          loggedInAt: r.logged_in_at,
          loggedOutAt: r.logged_out_at,
        })),
        orders: orders.rows.map((r: any) => ({
          id: r.id,
          orderNumber: r.order_number,
          status: r.status,
          createdAt: r.created_at,
          year: r.year,
          make: r.make,
          model: r.model,
          vin: r.vin,
          pickupCity: r.pickup_city,
          dropoffCity: r.dropoff_city,
          vehicleType: r.vehicle_type,
          subtotal: parseFloat(r.subtotal) || 0,
          total: parseFloat(r.total) || 0,
          dealerApproved: r.dealer_approved,
          paymentStopped: r.payment_stopped,
          dealerName: r.dealer_name || "—",
          dealerEmail: r.dealer_email || "—",
          revenue: parseFloat(r.revenue) || 0,
          amountReceived: parseFloat(r.amount_received) || 0,
          paymentMethod: r.payment_method,
          salesAgent: r.sales_agent,
          dispatchAgent: r.dispatch_agent,
          reconciled: r.reconciled,
          deliveryMonth: r.delivery_month,
        })),
        billing: billing.rows.map((r: any) => ({
          id: r.id,
          orderId: r.order_id,
          orderNumber: r.order_number,
          orderStatus: r.order_status,
          createdAt: r.created_at,
          year: r.year,
          make: r.make,
          model: r.model,
          pickupCity: r.pickup_city,
          dropoffCity: r.dropoff_city,
          dealerName: r.dealer_name || "—",
          revenue: parseFloat(r.revenue) || 0,
          saleRevenue: parseFloat(r.sale_revenue) || 0,
          hstCollected: parseFloat(r.hst_collected) || 0,
          processingFeeCollected: parseFloat(r.processing_fee_collected) || 0,
          paymentMethod: r.payment_method,
          amountReceived: parseFloat(r.amount_received) || 0,
          salesAgent: r.sales_agent,
          dispatchAgent: r.dispatch_agent,
          reconciled: r.reconciled,
          deliveryMonth: r.delivery_month,
          revenueCollectedMonth: r.revenue_collected_month,
          refundAmount: parseFloat(r.refund_amount) || 0,
          refundReason: r.refund_reason,
        })),
      });
    } catch (e: any) {
      console.error("[Traction]", e);
      res.status(500).json({ error: "Failed to load traction data" });
    }
  });

  app.post("/api/dealer/logout", async (req, res) => {
    const sess = req.session as any;
    delete sess.dealerUserId;
    delete sess.dealerEmail;
    delete sess.dealerName;
    // Clear any pending 2FA codes but keep the verified timestamp so
    // the 3-hour window persists if they log back in within that period
    delete sess.dealer2faCode;
    delete sess.dealer2faCodeExpiry;
    delete sess.dealer2faPendingEmail;
    res.json({ success: true });
  });

  app.post("/api/dealer-admin/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) return res.status(400).json({ error: "Email and password required" });

      const users = await storage.getUsers();
      const staffUser = users.find((u: any) => u.email?.toLowerCase() === email.toLowerCase());
      if (!staffUser) return res.status(401).json({ error: "Invalid credentials" });

      const bcrypt = await import("bcryptjs");
      const valid = await bcrypt.default.compare(password, staffUser.password);
      if (!valid) return res.status(401).json({ error: "Invalid credentials" });

      (req.session as any).dealerAdminStaffId = staffUser.id;
      (req.session as any).dealerAdminStaffName = staffUser.name;
      (req.session as any).dealerAdminStaffEmail = staffUser.email;
      res.json({ success: true, staffName: staffUser.name });
    } catch (error: any) {
      console.error("Dealer admin login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.get("/api/dealer-admin/me", async (req, res) => {
    const staffId = (req.session as any)?.dealerAdminStaffId;
    if (!staffId) return res.status(401).json({ error: "Not authenticated" });
    res.json({
      staffId,
      staffName: (req.session as any).dealerAdminStaffName,
      staffEmail: (req.session as any).dealerAdminStaffEmail,
    });
  });

  app.post("/api/dealer-admin/logout", async (req, res) => {
    delete (req.session as any).dealerAdminStaffId;
    delete (req.session as any).dealerAdminStaffName;
    delete (req.session as any).dealerAdminStaffEmail;
    res.json({ success: true });
  });

  app.get("/api/dealer-admin/dealers", async (req, res) => {
    const staffId = (req.session as any)?.dealerAdminStaffId;
    if (!staffId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const allDealers = await storage.getDealers();
      res.json(allDealers);
    } catch (error: any) {
      console.error("Admin get dealers error:", error);
      res.status(500).json({ error: "Failed to load dealers" });
    }
  });

  app.get("/api/dealer-admin/dealers/:dealerId/orders", async (req, res) => {
    const staffId = (req.session as any)?.dealerAdminStaffId;
    if (!staffId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT id, order_number as "orderNumber", name, email, phone,
          pickup_city as "pickupCity", dropoff_city as "dropoffCity",
          pickup_address as "pickupAddress", dropoff_address as "dropoffAddress",
          vehicle_type as "vehicleType", year, make, model, vin,
          status, total, subtotal, dealer_id as "dealerId",
          vehicle_notes as "vehicleNotes", vehicle_operable as "vehicleOperable",
          payment_stopped as "paymentStopped",
          payment_status as "paymentStatus",
          platform_fee as "platformFee", bid_fee as "bidFee", carrier_payout as "carrierPayout",
          paid_at as "paidAt",
          created_at as "createdAt"
        FROM orders WHERE dealer_id = $1 ORDER BY created_at DESC`,
        [req.params.dealerId]
      );
      p.end();
      res.json(result.rows);
    } catch (error: any) {
      console.error("Admin get dealer orders error:", error);
      res.status(500).json({ error: "Failed to load orders" });
    }
  });

  app.delete("/api/dealer-admin/orders/:orderId", async (req, res) => {
    const staffId = (req.session as any)?.dealerAdminStaffId;
    if (!staffId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("DELETE FROM orders WHERE id = $1", [req.params.orderId]);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Admin delete order error:", error);
      res.status(500).json({ error: "Failed to delete order" });
    }
  });

  app.post("/api/dealer-admin/orders/:orderId/stop-payment", async (req, res) => {
    const staffId = (req.session as any)?.dealerAdminStaffId;
    if (!staffId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("UPDATE orders SET payment_stopped = true WHERE id = $1", [req.params.orderId]);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Admin stop payment error:", error);
      res.status(500).json({ error: "Failed to stop payment" });
    }
  });

  app.post("/api/dealer/checkout", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { orderId } = req.body;
      if (!orderId) return res.status(400).json({ error: "Order ID required" });

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderResult = await p.query(
        `SELECT o.id, o.order_number, o.total, o.pickup_city, o.dropoff_city, o.year, o.make, o.model, o.vin,
                o.payment_stopped, o.payment_status, o.dealer_id,
                COALESCE(d.province, 'ON') as dealer_province
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id::text
         WHERE o.id = $1 AND o.dealer_id = $2`,
        [orderId, dealerId]
      );

      if (orderResult.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
      const order = orderResult.rows[0];

      if (order.payment_stopped) { p.end(); return res.status(400).json({ error: "Payment has been stopped by admin" }); }
      if (order.payment_status === "paid") { p.end(); return res.status(400).json({ error: "This order has already been paid" }); }

      const transportRate = parseFloat(order.total || "0");
      if (transportRate <= 0) { p.end(); return res.status(400).json({ error: "Order has no price set" }); }

      const dealerProvince = (order.dealer_province || "ON").toUpperCase().trim();
      const taxInfo = provinceTaxRates[dealerProvince as keyof typeof provinceTaxRates] || provinceTaxRates['ON'];
      const platformFee = transportRate <= 500 ? 5 : transportRate <= 1000 ? 8 : 10;
      const bookingFee = transportRate <= 500 ? 30 : transportRate <= 1000 ? 60 : transportRate <= 1500 ? 85 : 100;
      const subtotal = transportRate + platformFee;
      const taxAmount = Math.round(subtotal * taxInfo.rate * 100) / 100;
      const netPayable = Math.max(0, transportRate - bookingFee);
      const carrierPayout = Math.round(netPayable * (1 + taxInfo.rate) * 100) / 100;

      const stripe = await getUncachableStripeClient();

      const host = req.get("host") || "";
      const protocol = host.includes("localhost") ? "http" : "https";
      const baseUrl = `${protocol}://${host}`;

      const session = await stripe.checkout.sessions.create({
        payment_method_types: ["acss_debit"],
        line_items: [
          {
            price_data: {
              currency: "cad",
              product_data: {
                name: `Vehicle Transport - ${order.year || ""} ${order.make || ""} ${order.model || ""}`.trim(),
                description: `Order #${order.order_number}: ${order.pickup_city || "Pickup"} → ${order.dropoff_city || "Delivery"}`,
              },
              unit_amount: Math.round(transportRate * 100),
            },
            quantity: 1,
          },
          {
            price_data: {
              currency: "cad",
              product_data: {
                name: "Platform Fee",
                description: "Haul.VIN platform service fee",
              },
              unit_amount: Math.round(platformFee * 100),
            },
            quantity: 1,
          },
          {
            price_data: {
              currency: "cad",
              product_data: {
                name: `${taxInfo.name} Tax`,
                description: `${(taxInfo.rate * 100).toFixed(taxInfo.rate === 0.14975 ? 3 : 0)}% — delivery province: ${dealerProvince}`,
              },
              unit_amount: Math.round(taxAmount * 100),
            },
            quantity: 1,
          },
        ],
        payment_method_options: {
          acss_debit: {
            mandate_options: {
              payment_schedule: "sporadic",
              transaction_type: "business",
            },
            verification_method: "instant",
          },
        },
        mode: "payment",
        success_url: `${baseUrl}/dealer/dashboard?payment=success&order=${order.order_number}`,
        cancel_url: `${baseUrl}/dealer/dashboard?payment=cancelled&order=${order.order_number}`,
        metadata: {
          orderId: order.id,
          orderNumber: order.order_number,
          dealerId,
          transportRate: String(transportRate),
          platformFee: String(platformFee),
          bidFee: String(bookingFee),
          carrierPayout: String(carrierPayout),
          taxAmount: String(taxAmount),
          dealerProvince,
          type: "dealer_transport_payment",
        },
      });

      await p.query(
        `UPDATE orders SET
          stripe_checkout_session_id = $1,
          platform_fee = $2, bid_fee = $3, carrier_payout = $4,
          payment_status = 'processing'
        WHERE id = $5`,
        [session.id, platformFee, bookingFee, carrierPayout, order.id]
      );
      p.end();

      res.json({ url: session.url, sessionId: session.id });
    } catch (error: any) {
      console.error("Dealer checkout error:", error);
      res.status(500).json({ error: "Failed to create checkout session" });
    }
  });

  app.post("/api/dealer/checkout/verify", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { sessionId, orderId } = req.body;
      if (!sessionId && !orderId) return res.status(400).json({ error: "Session ID or Order ID required" });

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      let checkoutSessionId = sessionId;
      if (!checkoutSessionId && orderId) {
        const r = await p.query("SELECT stripe_checkout_session_id FROM orders WHERE id = $1 AND dealer_id = $2", [orderId, dealerId]);
        checkoutSessionId = r.rows[0]?.stripe_checkout_session_id;
      }

      if (!checkoutSessionId) { p.end(); return res.status(404).json({ error: "No checkout session found" }); }

      const stripe = await getUncachableStripeClient();
      const session = await stripe.checkout.sessions.retrieve(checkoutSessionId);

      if (session.payment_status === "paid") {
        await p.query(
          `UPDATE orders SET
            payment_status = 'paid',
            stripe_payment_intent_id = $1,
            paid_at = NOW()
          WHERE stripe_checkout_session_id = $2`,
          [session.payment_intent, checkoutSessionId]
        );

        eventTracker.trackPaymentEvent({
          dealerId,
          eventType: "payment_succeeded",
          orderId: orderId || undefined,
          amount: session.amount_total ? session.amount_total / 100 : undefined,
          currency: (session.currency || "cad").toUpperCase(),
          stripePaymentIntentId: session.payment_intent as string,
        }).catch(err => console.error("[HubSpot] Payment tracking error:", err));
      }

      p.end();
      res.json({ paymentStatus: session.payment_status, amount: session.amount_total });
    } catch (error: any) {
      console.error("Checkout verify error:", error);
      res.status(500).json({ error: "Failed to verify payment" });
    }
  });

  app.post("/api/dealer-admin/checkout", async (req, res) => {
    const staffId = (req.session as any)?.dealerAdminStaffId;
    if (!staffId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { orderId } = req.body;
      if (!orderId) return res.status(400).json({ error: "Order ID required" });

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderResult = await p.query(
        `SELECT o.id, o.order_number, o.total, o.pickup_city, o.dropoff_city, o.year, o.make, o.model, o.vin,
                o.payment_stopped, o.payment_status, o.dealer_id,
                COALESCE(d.province, 'ON') as dealer_province
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id::text
         WHERE o.id = $1`,
        [orderId]
      );

      if (orderResult.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
      const order = orderResult.rows[0];

      const transportRate = parseFloat(order.total || "0");
      if (transportRate <= 0) { p.end(); return res.status(400).json({ error: "Order has no price set" }); }

      const dealerProvince = (order.dealer_province || "ON").toUpperCase().trim();
      const taxInfo = provinceTaxRates[dealerProvince as keyof typeof provinceTaxRates] || provinceTaxRates['ON'];
      const platformFee = transportRate <= 500 ? 5 : transportRate <= 1000 ? 8 : 10;
      const bookingFee = transportRate <= 500 ? 30 : transportRate <= 1000 ? 60 : transportRate <= 1500 ? 85 : 100;
      const subtotal = transportRate + platformFee;
      const taxAmount = Math.round(subtotal * taxInfo.rate * 100) / 100;
      const netPayable = Math.max(0, transportRate - bookingFee);
      const carrierPayout = Math.round(netPayable * (1 + taxInfo.rate) * 100) / 100;

      const stripe = await getUncachableStripeClient();

      const host = req.get("host") || "";
      const protocol = host.includes("localhost") ? "http" : "https";
      const baseUrl = `${protocol}://${host}`;

      const session = await stripe.checkout.sessions.create({
        payment_method_types: ["acss_debit"],
        line_items: [
          {
            price_data: {
              currency: "cad",
              product_data: {
                name: `Vehicle Transport - ${order.year || ""} ${order.make || ""} ${order.model || ""}`.trim(),
                description: `Order #${order.order_number}: ${order.pickup_city || "Pickup"} → ${order.dropoff_city || "Delivery"}`,
              },
              unit_amount: Math.round(transportRate * 100),
            },
            quantity: 1,
          },
          {
            price_data: {
              currency: "cad",
              product_data: {
                name: "Platform Fee",
                description: "Haul.VIN platform service fee",
              },
              unit_amount: Math.round(platformFee * 100),
            },
            quantity: 1,
          },
          {
            price_data: {
              currency: "cad",
              product_data: {
                name: `${taxInfo.name} Tax`,
                description: `${(taxInfo.rate * 100).toFixed(taxInfo.rate === 0.14975 ? 3 : 0)}% — delivery province: ${dealerProvince}`,
              },
              unit_amount: Math.round(taxAmount * 100),
            },
            quantity: 1,
          },
        ],
        payment_method_options: {
          acss_debit: {
            mandate_options: {
              payment_schedule: "sporadic",
              transaction_type: "business",
            },
            verification_method: "instant",
          },
        },
        mode: "payment",
        success_url: `${baseUrl}/dealer/admin?payment=success&order=${order.order_number}`,
        cancel_url: `${baseUrl}/dealer/admin?payment=cancelled&order=${order.order_number}`,
        metadata: {
          orderId: order.id,
          orderNumber: order.order_number,
          dealerId: order.dealer_id,
          transportRate: String(transportRate),
          platformFee: String(platformFee),
          bidFee: String(bookingFee),
          carrierPayout: String(carrierPayout),
          taxAmount: String(taxAmount),
          dealerProvince,
          type: "admin_dealer_transport_payment",
        },
      });

      await p.query(
        `UPDATE orders SET
          stripe_checkout_session_id = $1,
          platform_fee = $2, bid_fee = $3, carrier_payout = $4,
          payment_status = 'processing'
        WHERE id = $5`,
        [session.id, platformFee, bookingFee, carrierPayout, order.id]
      );
      p.end();

      res.json({ url: session.url, sessionId: session.id });
    } catch (error: any) {
      console.error("Admin checkout error:", error);
      res.status(500).json({ error: "Failed to create checkout session" });
    }
  });

  // ===== Dealer Bank Account (Stripe Auto-Debit) =====

  app.get("/api/dealer/bank/status", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const r = await p.query(
        `SELECT stripe_customer_id, stripe_payment_method_id, stripe_mandate_status, stripe_pm_last4, stripe_pm_bank_name FROM dealers WHERE id = $1`,
        [dealerId]
      );
      p.end();
      const d = r.rows[0];
      if (!d?.stripe_payment_method_id) return res.json({ linked: false });
      res.json({
        linked: true,
        mandateStatus: d.stripe_mandate_status || "active",
        last4: d.stripe_pm_last4,
        bankName: d.stripe_pm_bank_name,
      });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to get bank status" });
    }
  });

  app.post("/api/dealer/bank/setup", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const dr = await p.query(`SELECT id, company_name, email, stripe_customer_id FROM dealers WHERE id = $1`, [dealerId]);
      const dealer = dr.rows[0];
      if (!dealer) { p.end(); return res.status(404).json({ error: "Dealer not found" }); }

      const stripe = await getUncachableStripeClient();

      let stripeCustomerId = dealer.stripe_customer_id;
      if (!stripeCustomerId) {
        const customer = await stripe.customers.create({
          name: dealer.company_name,
          email: dealer.email,
          metadata: { dealerId, platform: "haul.vin" },
        });
        stripeCustomerId = customer.id;
        await p.query(`UPDATE dealers SET stripe_customer_id = $1 WHERE id = $2`, [stripeCustomerId, dealerId]);
      }

      const baseUrl = `${req.protocol}://${req.get("host")}`;
      const session = await stripe.checkout.sessions.create({
        mode: "setup",
        currency: "cad",
        payment_method_types: ["acss_debit"],
        customer: stripeCustomerId,
        payment_method_options: {
          acss_debit: {
            currency: "cad",
            mandate_options: {
              payment_schedule: "sporadic",
              transaction_type: "business",
            },
            verification_method: "automatic",
          },
        },
        success_url: `${baseUrl}/dealer/dashboard?bank=linked&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/dealer/dashboard?bank=cancelled`,
        metadata: { dealerId, type: "bank_account_setup" },
      });
      p.end();
      res.json({ url: session.url, sessionId: session.id });
    } catch (err: any) {
      console.error("Bank setup error:", err?.message || err);
      res.status(500).json({ error: "Failed to create bank setup session" });
    }
  });

  app.post("/api/dealer/bank/verify", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    const { sessionId } = req.body;
    if (!sessionId) return res.status(400).json({ error: "Session ID required" });
    try {
      const stripe = await getUncachableStripeClient();
      const session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ["setup_intent.payment_method"],
      });
      if (session.status !== "complete") return res.status(400).json({ error: "Setup not completed" });
      const si = session.setup_intent as any;
      const pm = si?.payment_method as any;
      if (!pm) return res.status(400).json({ error: "No payment method found" });

      const last4 = pm.acss_debit?.last4 || null;
      const bankName = pm.acss_debit?.bank_name || null;
      const mandateStatus = si.status === "succeeded" ? "active" : "pending";

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query(
        `UPDATE dealers SET stripe_payment_method_id = $1, stripe_mandate_status = $2, stripe_pm_last4 = $3, stripe_pm_bank_name = $4 WHERE id = $5`,
        [pm.id, mandateStatus, last4, bankName, dealerId]
      );
      p.end();
      res.json({ linked: true, last4, bankName, mandateStatus });
    } catch (err: any) {
      console.error("Bank verify error:", err);
      res.status(500).json({ error: "Failed to verify bank setup" });
    }
  });

  app.delete("/api/dealer/bank", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query(
        `UPDATE dealers SET stripe_payment_method_id = NULL, stripe_mandate_status = NULL, stripe_pm_last4 = NULL, stripe_pm_bank_name = NULL WHERE id = $1`,
        [dealerId]
      );
      p.end();
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: "Failed to remove bank account" });
    }
  });

  // Staff: get bank account status for a specific dealer
  app.get("/api/internal/dealer/:dealerId/bank/status", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const dr = await p.query(
        `SELECT stripe_payment_method_id, stripe_pm_last4, stripe_pm_bank_name, stripe_mandate_status FROM dealers WHERE id = $1`,
        [req.params.dealerId]
      );
      p.end();
      const dealer = dr.rows[0];
      if (!dealer || !dealer.stripe_payment_method_id) return res.json({ linked: false });
      res.json({
        linked: true,
        last4: dealer.stripe_pm_last4,
        bankName: dealer.stripe_pm_bank_name,
        mandateStatus: dealer.stripe_mandate_status,
      });
    } catch (err: any) {
      console.error("Staff bank status error:", err?.message || err);
      res.status(500).json({ error: "Failed to get bank status" });
    }
  });

  // Staff: remove bank account for a specific dealer
  app.delete("/api/internal/dealer/:dealerId/bank", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query(
        `UPDATE dealers SET stripe_payment_method_id = NULL, stripe_mandate_status = NULL, stripe_pm_last4 = NULL, stripe_pm_bank_name = NULL WHERE id = $1`,
        [req.params.dealerId]
      );
      p.end();
      res.json({ success: true });
    } catch (err: any) {
      console.error("Staff bank remove error:", err?.message || err);
      res.status(500).json({ error: "Failed to remove bank account" });
    }
  });

  // Staff: generate a bank setup link to send to a specific dealer
  app.post("/api/internal/dealer/:dealerId/bank/setup-link", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const dr = await p.query(`SELECT id, company_name, email, stripe_customer_id FROM dealers WHERE id = $1`, [req.params.dealerId]);
      const dealer = dr.rows[0];
      if (!dealer) { p.end(); return res.status(404).json({ error: "Dealer not found" }); }

      const stripe = await getUncachableStripeClient();
      let stripeCustomerId = dealer.stripe_customer_id;
      if (!stripeCustomerId) {
        const customer = await stripe.customers.create({
          name: dealer.company_name,
          email: dealer.email,
          metadata: { dealerId: dealer.id, platform: "haul.vin" },
        });
        stripeCustomerId = customer.id;
        await p.query(`UPDATE dealers SET stripe_customer_id = $1 WHERE id = $2`, [stripeCustomerId, dealer.id]);
      }

      const baseUrl = `${req.protocol}://${req.get("host")}`;
      const session = await stripe.checkout.sessions.create({
        mode: "setup",
        currency: "cad",
        payment_method_types: ["acss_debit"],
        customer: stripeCustomerId,
        payment_method_options: {
          acss_debit: {
            currency: "cad",
            mandate_options: {
              payment_schedule: "sporadic",
              transaction_type: "business",
            },
            verification_method: "automatic",
          },
        },
        success_url: `${baseUrl}/dealer/dashboard?bank=linked&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${baseUrl}/dealer/dashboard?bank=cancelled`,
        metadata: { dealerId: dealer.id, type: "bank_account_setup_staff_initiated" },
      });
      p.end();
      res.json({ url: session.url, dealerName: dealer.company_name });
    } catch (err: any) {
      console.error("Staff bank setup link error:", err?.message || err);
      res.status(500).json({ error: "Failed to generate bank setup link" });
    }
  });

  app.get("/api/dealer/orders", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT o.*,
                (SELECT json_agg(json_build_object(
                  'id', cb.id,
                  'carrierId', cb.carrier_id,
                  'carrierName', CASE WHEN cb.status = 'accepted' THEN COALESCE(c.company_name, CASE WHEN cb.notes LIKE 'Bid from %' THEN SUBSTRING(cb.notes FROM 10) ELSE 'Carrier' END) ELSE 'Verified Carrier' END,
                  'bidAmount', cb.bid_amount, 'bookingFee', cb.booking_fee, 'netPayable', cb.net_payable,
                  'pickupDate', cb.pickup_date, 'status', cb.status, 'createdAt', cb.created_at,
                  'carrierRating', (SELECT ROUND(AVG(cr.rating)::numeric, 1) FROM carrier_ratings cr WHERE cr.carrier_id::text = cb.carrier_id::text),
                  'carrierRatingCount', (SELECT COUNT(*) FROM carrier_ratings cr WHERE cr.carrier_id::text = cb.carrier_id::text),
                  'messageCount', (SELECT COUNT(*) FROM bid_messages bm WHERE bm.bid_id::text = cb.id::text)
                ) ORDER BY cb.bid_amount ASC)
                FROM carrier_bids cb LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
                WHERE cb.order_id::text = o.id) as bids,
                (SELECT json_build_object('rating', cr2.rating, 'review', cr2.review)
                 FROM carrier_ratings cr2 WHERE cr2.order_id::text = o.id LIMIT 1) as dealer_rating,
                (SELECT json_agg(json_build_object(
                  'carrierName', sl.carrier_name, 'legNumber', sl.leg_number,
                  'pickupDate', sl.pickup_date, 'legCost', sl.leg_cost
                ) ORDER BY sl.leg_number ASC)
                FROM shipment_legs sl WHERE sl.order_id = o.id AND sl.carrier_name IS NOT NULL AND sl.carrier_name != '') as shipment_carrier,
                (SELECT json_agg(json_build_object(
                  'carrierName', cc.carrier_name, 'costType', cc.cost_type,
                  'amountPaid', cc.amount_paid
                ))
                FROM carrier_costs cc WHERE cc.order_id = o.id AND cc.carrier_name IS NOT NULL AND cc.carrier_name != '') as carrier_cost_info
         FROM orders o WHERE o.dealer_id = $1 ORDER BY o.created_at DESC`,
        [dealerId]
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        orderNumber: r.order_number,
        status: r.status,
        pickupAddress: r.pickup_address,
        pickupCity: r.pickup_city,
        pickupNotes: r.pickup_notes,
        dropoffAddress: r.dropoff_address,
        dropoffCity: r.dropoff_city,
        dropoffNotes: r.dropoff_notes,
        year: r.year,
        make: r.make,
        model: r.model,
        vin: r.vin,
        vehicleType: r.vehicle_type,
        subtotal: r.subtotal,
        total: r.total,
        dealerApproved: r.dealer_approved,
        bids: r.bids || [],
        shipmentCarrier: r.shipment_carrier || null,
        carrierCostInfo: r.carrier_cost_info || null,
        dealerRating: r.dealer_rating || null,
        blockReason: r.block_reason || null,
        hasInsurance: r.has_insurance || false,
        insuranceAmount: r.insurance_amount || null,
        paymentStopped: r.payment_stopped || false,
        createdAt: r.created_at,
        gatePassUrl: r.gate_pass_url || null,
      })));
    } catch (error: any) {
      console.error("Dealer orders error:", error);
      res.status(500).json({ error: "Failed to load orders" });
    }
  });

  app.post("/api/dealer/orders", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { pickupAddress, pickupCity, pickupNotes, dropoffAddress, dropoffCity, dropoffNotes, savePickup, saveDropoff } = req.body;
      if (!pickupAddress || !dropoffAddress) return res.status(400).json({ error: "Pickup and delivery addresses required" });

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const dealerCheck = await p.query(
        "SELECT payment_no_info, payment_past_due FROM dealers WHERE id::text = $1",
        [dealerId]
      );
      const dealerFlags = dealerCheck.rows[0] || {};
      const isBlocked = dealerFlags.payment_no_info || dealerFlags.payment_past_due;
      let blockReason = "";
      if (dealerFlags.payment_no_info) blockReason = "no_payment_info";
      else if (dealerFlags.payment_past_due) blockReason = "payment_past_due";

      const vehiclesList = req.body.vehicles || [{ vin: req.body.vin, year: req.body.year, make: req.body.make, model: req.body.model, vehicleType: req.body.vehicleType, operable: true }];

      const createdOrders: any[] = [];

      for (const veh of vehiclesList) {
        const orderNumber = String(Math.floor(100000 + Math.random() * 900000));
        const order = await storage.createOrder({
          orderNumber,
          name: (req.session as any).dealerName || "Dealer Order",
          email: (req.session as any).dealerEmail || "",
          phone: "",
          pickupCity: pickupCity || pickupAddress,
          dropoffCity: dropoffCity || dropoffAddress,
          vehicleType: veh.vehicleType || "sedan",
          subtotal: "0",
          taxAmount: "0",
          processingFee: "0",
          total: "0",
          isQuoteOnly: false,
          isManualEntry: false,
        } as any);

        const vehicleNotes = !veh.operable && veh.inoperableNotes
          ? `INOPERABLE: ${veh.inoperableNotes}`
          : null;

        const orderStatus = isBlocked ? "access_blocked" : "pending_price";

        await p.query(
          `UPDATE orders SET 
            pickup_address = $1, pickup_notes = $2,
            dropoff_address = $3, dropoff_notes = $4,
            year = $5, make = $6, model = $7, vin = $8,
            dealer_id = $9, status = $13,
            vehicle_operable = $10, vehicle_notes = $11,
            block_reason = $14
          WHERE id = $12`,
          [pickupAddress, pickupNotes || null, dropoffAddress, dropoffNotes || null,
           veh.year || null, veh.make || null, veh.model || null, veh.vin || null,
           dealerId, veh.operable !== false, vehicleNotes, order.id,
           orderStatus, isBlocked ? blockReason : null]
        );
        createdOrders.push({ orderId: order.id, orderNumber });
      }

      if (savePickup) {
        await storage.createDealerRooftop(dealerId, { name: savePickup, address: pickupAddress, city: pickupCity, province: "" } as any);
      }
      if (saveDropoff) {
        await storage.createDealerRooftop(dealerId, { name: saveDropoff, address: dropoffAddress, city: dropoffCity, province: "" } as any);
      }

      p.end();

      for (const co of createdOrders) {
        eventTracker.trackOrderCreated({
          dealerId,
          orderId: co.orderId,
          metadata: { orderNumber: co.orderNumber, pickupCity, dropoffCity },
        }).catch(err => console.error("[HubSpot] Order tracking error:", err));
      }

      res.json({ success: true, orders: createdOrders, orderId: createdOrders[0]?.orderId, orderNumber: createdOrders[0]?.orderNumber, blocked: isBlocked, blockReason: blockReason || undefined });
    } catch (error: any) {
      console.error("Dealer create order error:", error);
      res.status(500).json({ error: "Failed to create order" });
    }
  });

  app.patch("/api/dealer/orders/:id/address", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { pickupAddress, pickupCity, pickupNotes, dropoffAddress, dropoffCity, dropoffNotes } = req.body;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const sets: string[] = [];
      const vals: any[] = [];
      if (pickupAddress !== undefined) { vals.push(pickupAddress); sets.push(`pickup_address = $${vals.length}`); }
      if (pickupCity !== undefined) { vals.push(pickupCity); sets.push(`pickup_city = $${vals.length}`); }
      if (pickupNotes !== undefined) { vals.push(pickupNotes); sets.push(`pickup_notes = $${vals.length}`); }
      if (dropoffAddress !== undefined) { vals.push(dropoffAddress); sets.push(`dropoff_address = $${vals.length}`); }
      if (dropoffCity !== undefined) { vals.push(dropoffCity); sets.push(`dropoff_city = $${vals.length}`); }
      if (dropoffNotes !== undefined) { vals.push(dropoffNotes); sets.push(`dropoff_notes = $${vals.length}`); }
      if (sets.length === 0) { p.end(); return res.json({ success: true }); }
      vals.push(req.params.id); vals.push(dealerId);
      await p.query(`UPDATE orders SET ${sets.join(", ")} WHERE id = $${vals.length - 1} AND dealer_id = $${vals.length}`, vals);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Update address error:", error);
      res.status(500).json({ error: "Failed to update address" });
    }
  });

  app.patch("/api/dealer/orders/:id/insurance", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { hasInsurance } = req.body;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const existing = await p.query(
        "SELECT has_insurance FROM orders WHERE id = $1 AND dealer_id = $2",
        [req.params.id, dealerId]
      );
      if (existing.rows.length > 0 && existing.rows[0].has_insurance && !hasInsurance) {
        p.end();
        return res.status(400).json({ error: "Insurance cannot be removed once added" });
      }
      await p.query(
        "UPDATE orders SET has_insurance = $1, insurance_amount = $2 WHERE id = $3 AND dealer_id = $4",
        [hasInsurance, hasInsurance ? "60" : null, req.params.id, dealerId]
      );
      p.end();
      res.json({ success: true, hasInsurance });
    } catch (error: any) {
      console.error("Update insurance error:", error);
      res.status(500).json({ error: "Failed to update insurance" });
    }
  });

  app.get("/api/dealer/invoices", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT id, order_number, year, make, model, vin, total, subtotal,
                freshbooks_invoice_id, status, created_at
         FROM orders WHERE dealer_id = $1 AND freshbooks_invoice_id IS NOT NULL
         ORDER BY created_at DESC`,
        [dealerId]
      );
      p.end();

      const statusMap: Record<string, string> = {
        "1": "draft", "2": "sent", "3": "partial", "4": "viewed", "5": "paid", "6": "paid"
      };

      const invoiceRows = result.rows.map((r: any) => ({
        id: r.id,
        orderNumber: r.order_number,
        invoiceNumber: r.order_number ? `INV-${r.order_number}` : null,
        year: r.year,
        make: r.make,
        model: r.model,
        amount: r.total || r.subtotal || "0",
        date: r.created_at,
        status: r.status === "delivered" ? "paid" : (r.freshbooks_invoice_id ? "sent" : "draft"),
        freshbooksInvoiceId: r.freshbooks_invoice_id,
      }));

      res.json(invoiceRows);
    } catch (error: any) {
      console.error("Dealer invoices error:", error);
      res.status(500).json({ error: "Failed to load invoices" });
    }
  });

  app.get("/api/dealer/rooftops", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const rooftops = await storage.getDealerRooftops(dealerId);
      res.json(rooftops);
    } catch {
      res.json([]);
    }
  });

  app.post("/api/dealer/orders/:id/approve", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("UPDATE orders SET dealer_approved = true, status = 'placed' WHERE id = $1 AND dealer_id = $2", [req.params.id, dealerId]);
      p.end();

      eventTracker.track({
        dealerId,
        eventType: "quote_accepted",
        entityType: "order",
        entityId: req.params.id,
        metadata: { action: "dealer_approved_quote" },
      }).catch(err => console.error("[HubSpot] Quote accept tracking error:", err));

      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to approve" });
    }
  });

  app.post("/api/dealer/orders/:id/deny", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("UPDATE orders SET dealer_approved = false, status = 'disqualified', disqualify_reason = 'Dealer declined quote' WHERE id = $1 AND dealer_id = $2", [req.params.id, dealerId]);
      p.end();
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Failed to deny" });
    }
  });

  app.post("/api/dealer/orders/:id/accept-bid", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { bidId } = req.body;
      if (!bidId) return res.status(400).json({ error: "Bid ID required" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderCheck = await p.query("SELECT id FROM orders WHERE id = $1 AND dealer_id = $2", [req.params.id, dealerId]);
      if (orderCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
      const bidCheck = await p.query("SELECT id, bid_amount FROM carrier_bids WHERE id = $1 AND order_id::text = $2", [bidId, req.params.id]);
      if (bidCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Bid not found" }); }
      await p.query("UPDATE carrier_bids SET status = 'accepted' WHERE id = $1", [bidId]);
      await p.query("UPDATE carrier_bids SET status = 'declined' WHERE order_id::text = $1 AND id != $2", [req.params.id, bidId]);
      const acceptedAmount = bidCheck.rows[0].bid_amount;
      await p.query("UPDATE orders SET status = 'placed', total = $1, subtotal = $1, dealer_approved = true WHERE id = $2", [acceptedAmount, req.params.id]);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Accept bid error:", error);
      res.status(500).json({ error: "Failed to accept bid" });
    }
  });

  app.get("/api/dealer/bids/:bidId/messages", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const bidCheck = await p.query(
        `SELECT cb.id FROM carrier_bids cb JOIN orders o ON o.id::text = cb.order_id::text WHERE cb.id::text = $1 AND o.dealer_id = $2`,
        [req.params.bidId, dealerId]
      );
      if (bidCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Bid not found" }); }
      const msgs = await p.query(
        `SELECT id, sender_type, message, created_at FROM bid_messages WHERE bid_id::text = $1 ORDER BY created_at ASC`,
        [req.params.bidId]
      );
      p.end();
      res.json(msgs.rows.map((m: any) => ({
        id: m.id,
        senderType: m.sender_type,
        message: m.message,
        createdAt: m.created_at,
      })));
    } catch (error: any) {
      console.error("Get bid messages error:", error);
      res.status(500).json({ error: "Failed to load messages" });
    }
  });

  app.post("/api/dealer/bids/:bidId/messages", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { message } = req.body;
      if (!message?.trim()) return res.status(400).json({ error: "Message required" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const bidCheck = await p.query(
        `SELECT cb.id, cb.order_id FROM carrier_bids cb JOIN orders o ON o.id::text = cb.order_id::text WHERE cb.id::text = $1 AND o.dealer_id = $2`,
        [req.params.bidId, dealerId]
      );
      if (bidCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Bid not found" }); }
      await p.query(
        `INSERT INTO bid_messages (bid_id, order_id, sender_type, sender_id, message) VALUES ($1, $2, 'dealer', $3, $4)`,
        [req.params.bidId, bidCheck.rows[0].order_id, dealerId, message.trim()]
      );
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Send bid message error:", error);
      res.status(500).json({ error: "Failed to send message" });
    }
  });

  app.get("/api/dealer/reports", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const fromDate = req.query.from ? new Date(req.query.from as string) : null;
      const toDate = req.query.to ? new Date(req.query.to as string) : null;

      let dateFilter = "";
      const params: any[] = [dealerId];
      if (fromDate && !isNaN(fromDate.getTime())) {
        params.push(fromDate.toISOString());
        dateFilter += ` AND o.created_at >= $${params.length}`;
      }
      if (toDate && !isNaN(toDate.getTime())) {
        const endOfDay = new Date(toDate);
        endOfDay.setHours(23, 59, 59, 999);
        params.push(endOfDay.toISOString());
        dateFilter += ` AND o.created_at <= $${params.length}`;
      }

      const ordersRes = await p.query(
        `SELECT o.id, o.order_number, o.status, o.created_at, o.pickup_date, o.picked_up_at,
                o.delivered_at, o.dispatch_stage, o.total, o.subtotal, o.pickup_city, o.dropoff_city,
                o.vehicle_type, o.year, o.make, o.model, o.payment_status, o.dealer_approved,
                (SELECT cb.carrier_id FROM carrier_bids cb WHERE cb.order_id::text = o.id AND cb.status = 'accepted' LIMIT 1) as carrier_id,
                (SELECT COALESCE(c.company_name, CASE WHEN cb2.notes LIKE 'Bid from %' THEN SUBSTRING(cb2.notes FROM 10) ELSE 'Carrier' END)
                 FROM carrier_bids cb2 LEFT JOIN carriers c ON c.id::text = cb2.carrier_id::text
                 WHERE cb2.order_id::text = o.id AND cb2.status = 'accepted' LIMIT 1) as carrier_name,
                (SELECT cb3.bid_amount FROM carrier_bids cb3 WHERE cb3.order_id::text = o.id AND cb3.status = 'accepted' LIMIT 1) as carrier_cost
         FROM orders o WHERE o.dealer_id = $1${dateFilter} ORDER BY o.created_at DESC`,
        params
      );

      const orders = ordersRes.rows;
      const now = new Date();
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

      const totalOrders = orders.length;
      const deliveredOrders = orders.filter((o: any) => o.status === 'delivered');
      const inTransitOrders = orders.filter((o: any) => ['dispatched', 'picked_up'].includes(o.status) || o.dispatch_stage === 'picked_up');
      const pendingOrders = orders.filter((o: any) => ['pending_price', 'quote', 'placed', 'accepted'].includes(o.status));

      const recentOrders = orders.filter((o: any) => new Date(o.created_at) >= thirtyDaysAgo);
      const recentDelivered = deliveredOrders.filter((o: any) => o.delivered_at && new Date(o.delivered_at) >= thirtyDaysAgo);

      let onTimePickups = 0, totalPickupsWithData = 0;
      let onTimeDeliveries = 0, totalDeliveriesWithData = 0;
      const deliveryTimes: number[] = [];
      const carrierDelayMap: Record<string, { name: string; pickupDelays: number[]; deliveryDelays: number[] }> = {};

      for (const o of orders) {
        const scheduledPickup = o.pickup_date ? new Date(o.pickup_date) : null;
        const actualPickup = o.picked_up_at ? new Date(o.picked_up_at) : null;
        const actualDelivery = o.delivered_at ? new Date(o.delivered_at) : null;
        const carrierName = o.carrier_name || 'Unknown';

        if (!carrierDelayMap[carrierName]) {
          carrierDelayMap[carrierName] = { name: carrierName, pickupDelays: [], deliveryDelays: [] };
        }

        if (scheduledPickup && actualPickup) {
          totalPickupsWithData++;
          const diffDays = (actualPickup.getTime() - scheduledPickup.getTime()) / (1000 * 60 * 60 * 24);
          if (diffDays <= 1) {
            onTimePickups++;
          } else {
            carrierDelayMap[carrierName].pickupDelays.push(diffDays);
          }
        }

        if (actualPickup && actualDelivery) {
          const transitDays = (actualDelivery.getTime() - actualPickup.getTime()) / (1000 * 60 * 60 * 24);
          deliveryTimes.push(transitDays);

          if (scheduledPickup) {
            totalDeliveriesWithData++;
            const expectedTransit = 7;
            const expectedDelivery = new Date(scheduledPickup.getTime() + expectedTransit * 24 * 60 * 60 * 1000);
            if (actualDelivery <= expectedDelivery) {
              onTimeDeliveries++;
            } else {
              const delayDays = (actualDelivery.getTime() - expectedDelivery.getTime()) / (1000 * 60 * 60 * 24);
              carrierDelayMap[carrierName].deliveryDelays.push(delayDays);
            }
          }
        }
      }

      const onTimePickupRate = totalPickupsWithData > 0 ? Math.round((onTimePickups / totalPickupsWithData) * 1000) / 10 : null;
      const onTimeDeliveryRate = totalDeliveriesWithData > 0 ? Math.round((onTimeDeliveries / totalDeliveriesWithData) * 1000) / 10 : null;
      const avgDeliveryDays = deliveryTimes.length > 0 ? Math.round((deliveryTimes.reduce((a: number, b: number) => a + b, 0) / deliveryTimes.length) * 10) / 10 : null;

      const topPickupDelayCarriers = Object.values(carrierDelayMap)
        .filter((c: any) => c.pickupDelays.length > 0)
        .map((c: any) => ({
          carrier: c.name,
          avgDelay: Math.round((c.pickupDelays.reduce((a: number, b: number) => a + b, 0) / c.pickupDelays.length) * 10) / 10,
          delayCount: c.pickupDelays.length,
          pctOfAllDelays: 0,
        }))
        .sort((a: any, b: any) => b.delayCount - a.delayCount)
        .slice(0, 5);

      const totalPickupDelays = topPickupDelayCarriers.reduce((s: number, c: any) => s + c.delayCount, 0) || 1;
      topPickupDelayCarriers.forEach((c: any) => { c.pctOfAllDelays = Math.round((c.delayCount / totalPickupDelays) * 1000) / 10; });

      const topDeliveryDelayCarriers = Object.values(carrierDelayMap)
        .filter((c: any) => c.deliveryDelays.length > 0)
        .map((c: any) => ({
          carrier: c.name,
          avgDelay: Math.round((c.deliveryDelays.reduce((a: number, b: number) => a + b, 0) / c.deliveryDelays.length) * 10) / 10,
          delayCount: c.deliveryDelays.length,
          pctOfAllDelays: 0,
        }))
        .sort((a: any, b: any) => b.delayCount - a.delayCount)
        .slice(0, 5);

      const totalDeliveryDelays = topDeliveryDelayCarriers.reduce((s: number, c: any) => s + c.delayCount, 0) || 1;
      topDeliveryDelayCarriers.forEach((c: any) => { c.pctOfAllDelays = Math.round((c.delayCount / totalDeliveryDelays) * 1000) / 10; });

      const monthlyData: Record<string, { orders: number; delivered: number; vehicles: number; spend: number; carrierCost: number }> = {};
      for (let i = 0; i < 12; i++) {
        const d = new Date(now);
        d.setMonth(d.getMonth() - i);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        monthlyData[key] = { orders: 0, delivered: 0, vehicles: 0, spend: 0, carrierCost: 0 };
      }

      for (const o of orders) {
        const created = new Date(o.created_at);
        const key = `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}`;
        if (monthlyData[key]) {
          monthlyData[key].orders++;
          monthlyData[key].vehicles++;
          monthlyData[key].spend += parseFloat(o.total || '0');
          monthlyData[key].carrierCost += parseFloat(o.carrier_cost || '0');
        }
        if (o.status === 'delivered' && o.delivered_at) {
          const delKey = `${new Date(o.delivered_at).getFullYear()}-${String(new Date(o.delivered_at).getMonth() + 1).padStart(2, '0')}`;
          if (monthlyData[delKey]) monthlyData[delKey].delivered++;
        }
      }

      const monthlyTrend = Object.entries(monthlyData)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, data]) => ({ month, ...data }));

      const totalSpend = orders.reduce((s: number, o: any) => s + parseFloat(o.total || '0'), 0);
      const totalCarrierCost = orders.reduce((s: number, o: any) => s + parseFloat(o.carrier_cost || '0'), 0);
      const periodSpend = recentOrders.reduce((s: number, o: any) => s + parseFloat(o.total || '0'), 0);

      const deliveryTimesTrend = deliveryTimes.length > 0
        ? monthlyTrend.map(m => {
            const monthOrders = orders.filter((o: any) => {
              if (!o.picked_up_at || !o.delivered_at) return false;
              const del = new Date(o.delivered_at);
              return `${del.getFullYear()}-${String(del.getMonth() + 1).padStart(2, '0')}` === m.month;
            });
            const times = monthOrders.map((o: any) => (new Date(o.delivered_at).getTime() - new Date(o.picked_up_at).getTime()) / (1000 * 60 * 60 * 24));
            return { month: m.month, avgDays: times.length > 0 ? Math.round((times.reduce((a: number, b: number) => a + b, 0) / times.length) * 10) / 10 : null };
          })
        : [];

      const topLanes = orders.reduce((acc: Record<string, number>, o: any) => {
        const lane = `${o.pickup_city || '?'} → ${o.dropoff_city || '?'}`;
        acc[lane] = (acc[lane] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);
      const topLanesList = Object.entries(topLanes).sort(([, a], [, b]) => (b as number) - (a as number)).slice(0, 5).map(([lane, count]) => ({ lane, count }));

      p.end();

      res.json({
        summary: {
          totalOrders,
          deliveredCount: deliveredOrders.length,
          inTransitCount: inTransitOrders.length,
          pendingCount: pendingOrders.length,
          totalSpend: Math.round(totalSpend * 100) / 100,
          totalCarrierCost: Math.round(totalCarrierCost * 100) / 100,
          periodSpend: Math.round(periodSpend * 100) / 100,
          mtdOrders: recentOrders.length,
          mtdDelivered: recentDelivered.length,
        },
        performance: {
          onTimePickupRate,
          onTimeDeliveryRate,
          avgDeliveryDays,
          topPickupDelayCarriers,
          topDeliveryDelayCarriers,
        },
        monthlyTrend,
        deliveryTimesTrend,
        topLanes: topLanesList,
      });
    } catch (error: any) {
      console.error("Dealer reports error:", error);
      res.status(500).json({ error: "Failed to generate reports" });
    }
  });

  app.get("/api/dealer/market-prices", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { origin, destination, vehicleType } = req.query;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      let query = `SELECT origin_city, origin_province, destination_city, destination_province, vehicle_type,
              COUNT(*)::int as move_count,
              ROUND(AVG(price)::numeric, 2) as avg_price,
              MIN(price)::numeric as min_price,
              MAX(price)::numeric as max_price
       FROM market_price_data WHERE 1=1`;
      const params: any[] = [];
      if (origin) { params.push(`%${origin}%`); query += ` AND LOWER(origin_city) LIKE LOWER($${params.length})`; }
      if (destination) { params.push(`%${destination}%`); query += ` AND LOWER(destination_city) LIKE LOWER($${params.length})`; }
      if (vehicleType) { params.push(vehicleType); query += ` AND vehicle_type = $${params.length}`; }
      query += ` GROUP BY origin_city, origin_province, destination_city, destination_province, vehicle_type ORDER BY move_count DESC LIMIT 50`;
      const result = await p.query(query, params);
      p.end();

      eventTracker.trackMarketpriceSearch({
        dealerId,
        searchParams: { origin, destination, vehicleType },
        ipAddress: req.ip,
        userAgent: req.headers["user-agent"],
      }).catch(err => console.error("[HubSpot] Market price search tracking error:", err));

      res.json(result.rows);
    } catch (error: any) {
      console.error("Dealer market price search error:", error);
      res.status(500).json({ error: "Failed to search market prices" });
    }
  });

  app.get("/api/carrier/bids/:bidId/messages", async (req, res) => {
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const msgs = await p.query(
        `SELECT id, sender_type, message, created_at FROM bid_messages WHERE bid_id::text = $1 ORDER BY created_at ASC`,
        [req.params.bidId]
      );
      p.end();
      res.json(msgs.rows.map((m: any) => ({
        id: m.id,
        senderType: m.sender_type,
        message: m.message,
        createdAt: m.created_at,
      })));
    } catch (error: any) {
      console.error("Get carrier bid messages error:", error);
      res.status(500).json({ error: "Failed to load messages" });
    }
  });

  app.post("/api/carrier/bids/:bidId/messages", async (req, res) => {
    try {
      const { message, carrierId } = req.body;
      if (!message?.trim()) return res.status(400).json({ error: "Message required" });
      if (!carrierId) return res.status(400).json({ error: "Carrier ID required" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const bidCheck = await p.query(
        `SELECT id, order_id FROM carrier_bids WHERE id::text = $1 AND carrier_id::text = $2`,
        [req.params.bidId, carrierId]
      );
      if (bidCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Bid not found" }); }
      await p.query(
        `INSERT INTO bid_messages (bid_id, order_id, sender_type, sender_id, message) VALUES ($1, $2, 'carrier', $3, $4)`,
        [req.params.bidId, bidCheck.rows[0].order_id, carrierId, message.trim()]
      );
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Send carrier bid message error:", error);
      res.status(500).json({ error: "Failed to send message" });
    }
  });

  app.post("/api/dealer/orders/:orderId/rate", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { rating, review } = req.body;
      if (!rating || rating < 1 || rating > 5) return res.status(400).json({ error: "Rating must be 1-5" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderCheck = await p.query(
        `SELECT o.id, cb.carrier_id FROM orders o
         LEFT JOIN carrier_bids cb ON cb.order_id::text = o.id AND cb.status = 'accepted'
         WHERE o.id = $1 AND o.dealer_id = $2 AND o.status = 'delivered'`,
        [req.params.orderId, dealerId]
      );
      if (orderCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Delivered order not found" }); }
      const carrierId = orderCheck.rows[0].carrier_id;
      if (!carrierId) { p.end(); return res.status(400).json({ error: "No carrier found for this order" }); }
      const existing = await p.query("SELECT id FROM carrier_ratings WHERE order_id::text = $1", [req.params.orderId]);
      if (existing.rows.length > 0) {
        await p.query("UPDATE carrier_ratings SET rating = $1, review = $2 WHERE order_id::text = $3", [rating, review || null, req.params.orderId]);
      } else {
        await p.query(
          "INSERT INTO carrier_ratings (order_id, carrier_id, dealer_id, rating, review) VALUES ($1, $2, $3, $4, $5)",
          [req.params.orderId, carrierId, dealerId, rating, review || null]
        );
      }
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Rate carrier error:", error);
      res.status(500).json({ error: "Failed to rate carrier" });
    }
  });

  app.get("/api/dealer/orders/:id/invoice", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const orderRes = await p.query(
        `SELECT o.*, d.company_name as dealer_company, d.contact_person as dealer_contact,
                d.email as dealer_email, d.phone as dealer_phone, d.address as dealer_address,
                d.city as dealer_city, d.province as dealer_province, d.postal_code as dealer_postal
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id
         WHERE o.id = $1 AND o.dealer_id = $2`,
        [req.params.id, dealerId]
      );
      if (orderRes.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
      const order = orderRes.rows[0];

      const bidRes = await p.query(
        `SELECT cb.*, c.company_name as carrier_company, c.contact_name as carrier_contact,
                c.contact_email as carrier_email, c.contact_phone as carrier_phone,
                c.address as carrier_address, c.city as carrier_city, c.province as carrier_province
         FROM carrier_bids cb
         LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
         WHERE cb.order_id::text = $1 AND cb.status = 'accepted'
         LIMIT 1`,
        [req.params.id]
      );
      let acceptedBid = bidRes.rows[0] || null;

      if (acceptedBid && !acceptedBid.carrier_company && acceptedBid.carrier_id) {
        const carrierLookup = await p.query(
          `SELECT company_name, contact_name, contact_email, contact_phone, address, city, province
           FROM carriers WHERE id::text = $1 OR LOWER(company_name) = LOWER($1) LIMIT 1`,
          [acceptedBid.carrier_id]
        );
        if (carrierLookup.rows.length > 0) {
          const cr = carrierLookup.rows[0];
          acceptedBid.carrier_company = cr.company_name;
          acceptedBid.carrier_contact = cr.contact_name;
          acceptedBid.carrier_email = cr.contact_email;
          acceptedBid.carrier_phone = cr.contact_phone;
          acceptedBid.carrier_address = cr.address;
          acceptedBid.carrier_city = cr.city;
          acceptedBid.carrier_province = cr.province;
        }
      }

      if (acceptedBid && acceptedBid.carrier_id && !acceptedBid.carrier_email) {
        const carrierByName = acceptedBid.notes?.startsWith("Bid from ") ? acceptedBid.notes.replace("Bid from ", "") : null;
        if (carrierByName) {
          const nameLookup = await p.query(
            `SELECT company_name, contact_name, contact_email, contact_phone, address, city, province
             FROM carriers WHERE LOWER(company_name) = LOWER($1) LIMIT 1`,
            [carrierByName]
          );
          if (nameLookup.rows.length > 0) {
            const cr = nameLookup.rows[0];
            acceptedBid.carrier_company = acceptedBid.carrier_company || cr.company_name;
            acceptedBid.carrier_contact = acceptedBid.carrier_contact || cr.contact_name;
            acceptedBid.carrier_email = acceptedBid.carrier_email || cr.contact_email;
            acceptedBid.carrier_phone = acceptedBid.carrier_phone || cr.contact_phone;
            acceptedBid.carrier_address = acceptedBid.carrier_address || cr.address;
            acceptedBid.carrier_city = acceptedBid.carrier_city || cr.city;
            acceptedBid.carrier_province = acceptedBid.carrier_province || cr.province;
          }
        }
      }
      p.end();

      const transportRate = acceptedBid ? parseFloat(acceptedBid.bid_amount) : parseFloat(order.total || "0");
      const platformFee = transportRate <= 500 ? 5 : transportRate <= 1000 ? 8 : 10;
      const insuranceAmount = order.has_insurance ? 60 : 0;
      const subtotal = transportRate + platformFee + insuranceAmount;

      const dropoffProv = (order.dropoff_city || order.dropoff_address || "").toUpperCase();
      const provTaxRates: Record<string, { rate: number; name: string }> = {
        'ON': { rate: 0.13, name: 'HST' }, 'QC': { rate: 0.14975, name: 'GST+QST' },
        'BC': { rate: 0.12, name: 'GST+PST' }, 'AB': { rate: 0.05, name: 'GST' },
        'SK': { rate: 0.11, name: 'GST+PST' }, 'MB': { rate: 0.12, name: 'GST+PST' },
        'NS': { rate: 0.14, name: 'HST' }, 'NB': { rate: 0.15, name: 'HST' },
        'PE': { rate: 0.15, name: 'HST' }, 'NL': { rate: 0.15, name: 'HST' },
      };
      let taxInfo = provTaxRates['ON'];
      for (const [prov, info] of Object.entries(provTaxRates)) {
        if (dropoffProv.includes(prov) || (order.dropoff_city || "").toUpperCase().includes(prov)) {
          taxInfo = info;
          break;
        }
      }
      const destProvince = order.dealer_province || "ON";
      if (provTaxRates[destProvince]) taxInfo = provTaxRates[destProvince];
      const dropoffProvince = (order.dropoff_address || order.dropoff_city || "");
      for (const [prov, info] of Object.entries(provTaxRates)) {
        if (dropoffProvince.toUpperCase().includes(prov)) {
          taxInfo = info;
          break;
        }
      }

      const taxAmount = subtotal * taxInfo.rate;
      const grandTotal = subtotal + taxAmount;

      const PDFDocument = (await import("pdfkit")).default;
      const doc = new PDFDocument({ size: "LETTER", margin: 50 });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="HaulVIN-Invoice-${order.order_number}.pdf"`);
      doc.pipe(res);

      const path = await import("path");
      const fs = await import("fs");
      const logoPath = path.default.join(process.cwd(), "client", "public", "haulvin-logo.png");
      if (fs.default.existsSync(logoPath)) {
        doc.image(logoPath, 50, 40, { width: 140 });
      } else {
        doc.fontSize(24).font("Helvetica-Bold").fillColor("#0891b2").text("Haul.VIN", 50, 50);
      }
      doc.fontSize(9).font("Helvetica").fillColor("#64748b").text("Vehicle Transport Platform", 50, 88);
      doc.text("www.haul.vin", 50, 100);

      doc.fontSize(20).font("Helvetica-Bold").fillColor("#0f172a").text("INVOICE", 400, 50, { align: "right" });
      doc.fontSize(10).font("Helvetica").fillColor("#475569");
      doc.text(`Invoice #: HV-${order.order_number}`, 400, 78, { align: "right" });
      doc.text(`Date: ${new Date().toLocaleDateString("en-CA")}`, 400, 92, { align: "right" });
      doc.text(`Order #: ${order.order_number}`, 400, 106, { align: "right" });

      doc.moveTo(50, 130).lineTo(562, 130).strokeColor("#e2e8f0").lineWidth(1).stroke();

      let y = 150;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("BILL TO", 50, y);
      y += 18;
      doc.fontSize(10).font("Helvetica-Bold").fillColor("#0f172a").text(order.dealer_company || order.name || "Dealer", 50, y);
      y += 14;
      doc.font("Helvetica").fillColor("#475569");
      if (order.dealer_contact) { doc.text(order.dealer_contact, 50, y); y += 14; }
      if (order.dealer_address) { doc.text(order.dealer_address, 50, y); y += 14; }
      const dealerCityLine = [order.dealer_city, order.dealer_province, order.dealer_postal].filter(Boolean).join(", ");
      if (dealerCityLine) { doc.text(dealerCityLine, 50, y); y += 14; }
      if (order.dealer_phone) { doc.text(`Phone: ${order.dealer_phone}`, 50, y); y += 14; }
      if (order.dealer_email) { doc.text(`Email: ${order.dealer_email}`, 50, y); y += 14; }

      if (acceptedBid) {
        const cx = 320;
        let cy = 150;
        doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("CARRIER", cx, cy);
        cy += 18;
        const carrierName = acceptedBid.carrier_company || (acceptedBid.notes?.startsWith("Bid from ") ? acceptedBid.notes.replace("Bid from ", "") : "Carrier");
        doc.fontSize(10).font("Helvetica-Bold").fillColor("#0f172a").text(carrierName, cx, cy);
        cy += 14;
        doc.font("Helvetica").fillColor("#475569");
        if (acceptedBid.carrier_contact) { doc.text(acceptedBid.carrier_contact, cx, cy); cy += 14; }
        if (acceptedBid.carrier_address) { doc.text(acceptedBid.carrier_address, cx, cy); cy += 14; }
        const carrierCityLine = [acceptedBid.carrier_city, acceptedBid.carrier_province].filter(Boolean).join(", ");
        if (carrierCityLine) { doc.text(carrierCityLine, cx, cy); cy += 14; }
        if (acceptedBid.carrier_phone) { doc.text(`Phone: ${acceptedBid.carrier_phone}`, cx, cy); cy += 14; }
        if (acceptedBid.carrier_email) { doc.text(`Email: ${acceptedBid.carrier_email}`, cx, cy); cy += 14; }
        y = Math.max(y, cy);
      }

      y += 10;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(1).stroke();
      y += 15;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("VEHICLE DETAILS", 50, y);
      y += 18;
      doc.fontSize(10).font("Helvetica").fillColor("#0f172a");
      doc.font("Helvetica-Bold").text(`${order.year || ""} ${order.make || ""} ${order.model || ""}`.trim(), 50, y);
      y += 14;
      doc.font("Helvetica").fillColor("#475569");
      if (order.vin) { doc.text(`VIN: ${order.vin}`, 50, y); y += 14; }
      if (order.vehicle_type) { doc.text(`Type: ${order.vehicle_type}`, 50, y); y += 14; }

      y += 10;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(1).stroke();
      y += 15;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("TRANSPORT ROUTE", 50, y);
      y += 18;
      doc.fontSize(10).fillColor("#475569");
      doc.font("Helvetica-Bold").fillColor("#16a34a").text("PICKUP:", 50, y);
      doc.font("Helvetica").fillColor("#0f172a").text(order.pickup_address || order.pickup_city || "N/A", 110, y);
      y += 14;
      if (order.pickup_city && order.pickup_address) {
        doc.font("Helvetica").fillColor("#475569").text(order.pickup_city, 110, y);
        y += 14;
      }
      y += 4;
      doc.font("Helvetica-Bold").fillColor("#dc2626").text("DROP-OFF:", 50, y);
      doc.font("Helvetica").fillColor("#0f172a").text(order.dropoff_address || order.dropoff_city || "N/A", 120, y);
      y += 14;
      if (order.dropoff_city && order.dropoff_address) {
        doc.font("Helvetica").fillColor("#475569").text(order.dropoff_city, 120, y);
        y += 14;
      }

      y += 10;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(1).stroke();
      y += 15;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("PRICING SUMMARY", 50, y);
      y += 22;

      const pricingBoxHeight = insuranceAmount > 0 ? 140 : 120;
      doc.roundedRect(50, y, 512, pricingBoxHeight, 6).fillColor("#f8fafc").fill();
      y += 12;

      const fmt = (n: number) => `$${n.toFixed(2)}`;
      doc.fontSize(10).font("Helvetica").fillColor("#475569").text("Transport Rate", 70, y);
      doc.font("Helvetica").fillColor("#0f172a").text(fmt(transportRate), 430, y, { align: "right", width: 112 });
      y += 18;

      doc.font("Helvetica").fillColor("#475569").text("Platform Fee", 70, y);
      doc.font("Helvetica").fillColor("#0f172a").text(fmt(platformFee), 430, y, { align: "right", width: 112 });
      y += 18;

      if (insuranceAmount > 0) {
        doc.font("Helvetica").fillColor("#475569").text("Shipping Insurance (Cover Genius)", 70, y);
        doc.font("Helvetica").fillColor("#0f172a").text(fmt(insuranceAmount), 430, y, { align: "right", width: 112 });
        y += 18;
      }

      doc.moveTo(70, y).lineTo(542, y).strokeColor("#cbd5e1").lineWidth(0.5).stroke();
      y += 8;

      doc.font("Helvetica-Bold").fillColor("#475569").text("Subtotal", 70, y);
      doc.font("Helvetica-Bold").fillColor("#0f172a").text(fmt(subtotal), 430, y, { align: "right", width: 112 });
      y += 18;

      doc.font("Helvetica").fillColor("#475569").text(`${taxInfo.name} (${(taxInfo.rate * 100).toFixed(2)}%)`, 70, y);
      doc.font("Helvetica").fillColor("#0f172a").text(fmt(taxAmount), 430, y, { align: "right", width: 112 });
      y += 22;

      doc.moveTo(70, y).lineTo(542, y).strokeColor("#0891b2").lineWidth(1.5).stroke();
      y += 10;

      doc.fontSize(13).font("Helvetica-Bold").fillColor("#0891b2").text("TOTAL DUE", 70, y);
      doc.font("Helvetica-Bold").fillColor("#0891b2").text(fmt(grandTotal), 430, y, { align: "right", width: 112 });

      y += 50;
      doc.fontSize(8).font("Helvetica").fillColor("#94a3b8").text("This invoice was generated by Haul.VIN — Canada's Vehicle Transport Platform.", 50, y, { align: "center", width: 512 });
      y += 12;
      doc.text("For questions, contact support@haul.vin", 50, y, { align: "center", width: 512 });

      doc.end();
    } catch (error: any) {
      console.error("Invoice generation error:", error);
      if (!res.headersSent) res.status(500).json({ error: "Failed to generate invoice" });
    }
  });

  app.get("/api/public/bid-status/:bidId", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT cb.id, cb.status, cb.bid_amount, cb.order_id, o.order_number
         FROM carrier_bids cb
         LEFT JOIN orders o ON o.id = cb.order_id::text
         WHERE cb.id = $1`,
        [req.params.bidId]
      );
      p.end();
      if (result.rows.length === 0) return res.status(404).json({ error: "Bid not found" });
      const b = result.rows[0];
      res.json({ bidId: b.id, status: b.status, bidAmount: b.bid_amount, orderNumber: b.order_number });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to check bid status" });
    }
  });

  app.get("/api/public/carrier-bids/:carrierName", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT cb.id, cb.status, cb.bid_amount, cb.booking_fee, cb.net_payable, cb.pickup_date, cb.notes, cb.created_at,
                o.order_number, o.year, o.make, o.model, o.pickup_city, o.dropoff_city
         FROM carrier_bids cb
         LEFT JOIN orders o ON o.id = cb.order_id::text
         WHERE cb.notes LIKE $1
         ORDER BY cb.created_at DESC`,
        [`Bid from ${req.params.carrierName}%`]
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        bidId: r.id,
        status: r.status,
        bidAmount: r.bid_amount,
        bookingFee: r.booking_fee,
        netPayable: r.net_payable,
        pickupDate: r.pickup_date,
        orderNumber: r.order_number,
        vehicle: `${r.year} ${r.make} ${r.model}`,
        route: `${r.pickup_city} → ${r.dropoff_city}`,
        createdAt: r.created_at,
      })));
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load bids" });
    }
  });

  app.get("/api/dealers", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const result = await storage.getDealers();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to get dealers" });
    }
  });

  app.post("/api/dealers", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertDealerSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const dealer = await storage.createDealer(parsed.data as any);
      res.json(dealer);
    } catch (error) {
      res.status(500).json({ error: "Failed to create dealer" });
    }
  });

  app.patch("/api/dealers/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = updateDealerSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const existingDealer = await storage.getDealer(req.params.id);
      const updated = await storage.updateDealer(req.params.id, parsed.data as any);
      if (!updated) return res.status(404).json({ error: "Dealer not found" });

      if (parsed.data.status && existingDealer && parsed.data.status !== existingDealer.status) {
        const oldStatus = existingDealer.status || "unknown";
        const newStatus = parsed.data.status;
        if (["prospect", "lead", "onboarded", "active"].includes(newStatus)) {
          eventTracker.trackDealerStatusChanged({
            dealerId: req.params.id,
            fromStatus: oldStatus,
            toStatus: newStatus,
            changedBy: (req.session as any).staffUserId,
          }).catch(err => console.error("[HubSpot] Status change tracking error:", err));

          crmService.upsertDealerAccount(updated).catch(err => console.error("[HubSpot] Company sync error:", err));

          if (newStatus === "lead") {
            crmService.syncDealerKdmContacts(updated).catch(err => console.error("[HubSpot] KDM contacts sync error:", err));
          } else {
            crmService.upsertDealerContact(updated).catch(err => console.error("[HubSpot] Contact sync error:", err));
          }
        }
      }

      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update dealer" });
    }
  });

  app.get("/api/dealers/:id/payment-flags", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        "SELECT payment_no_info, payment_past_due FROM dealers WHERE id::text = $1",
        [req.params.id]
      );
      p.end();
      if (result.rows.length === 0) return res.json({ paymentNoInfo: false, paymentPastDue: false });
      const d = result.rows[0];
      res.json({ paymentNoInfo: d.payment_no_info || false, paymentPastDue: d.payment_past_due || false });
    } catch (error: any) {
      res.status(500).json({ error: "Failed" });
    }
  });

  app.patch("/api/dealers/:id/payment-flags", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { paymentNoInfo, paymentPastDue } = req.body;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const sets: string[] = [];
      const vals: any[] = [];
      if (paymentNoInfo !== undefined) { vals.push(paymentNoInfo); sets.push(`payment_no_info = $${vals.length}`); }
      if (paymentPastDue !== undefined) { vals.push(paymentPastDue); sets.push(`payment_past_due = $${vals.length}`); }
      if (sets.length === 0) { p.end(); return res.json({ success: true }); }
      vals.push(req.params.id);
      await p.query(`UPDATE dealers SET ${sets.join(", ")} WHERE id::text = $${vals.length}`, vals);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      console.error("Update payment flags error:", error);
      res.status(500).json({ error: "Failed to update payment flags" });
    }
  });

  app.get("/api/dealer/payment-status", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        "SELECT payment_no_info, payment_past_due FROM dealers WHERE id::text = $1",
        [dealerId]
      );
      p.end();
      if (result.rows.length === 0) return res.json({ paymentNoInfo: false, paymentPastDue: false });
      const d = result.rows[0];
      res.json({ paymentNoInfo: d.payment_no_info || false, paymentPastDue: d.payment_past_due || false });
    } catch (error: any) {
      console.error("Payment status error:", error);
      res.status(500).json({ error: "Failed to check payment status" });
    }
  });

  app.post("/api/dealers/:id/set-password", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const { password } = req.body;
      if (!password || password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
      const bcrypt = await import("bcryptjs");
      const hash = await bcrypt.default.hash(password, 10);
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query("UPDATE dealers SET dealer_password = $1 WHERE id = $2 RETURNING id", [hash, req.params.id]);
      p.end();
      if (result.rows.length === 0) return res.status(404).json({ error: "Dealer not found" });
      res.json({ success: true });
    } catch (error) {
      console.error("Set dealer password error:", error);
      res.status(500).json({ error: "Failed to set password" });
    }
  });

  app.delete("/api/dealers/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const success = await storage.deleteDealer(req.params.id);
      if (!success) return res.status(404).json({ error: "Dealer not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete dealer" });
    }
  });

  app.get("/api/dealers/:id/activities", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const activities = await storage.getDealerActivities(req.params.id);
      res.json(activities);
    } catch (error) {
      res.status(500).json({ error: "Failed to get activities" });
    }
  });

  app.post("/api/dealers/:id/activities", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertDealerActivitySchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      const activity = await storage.addDealerActivity(req.params.id, { ...parsed.data, loggedBy: staffUser?.name || "Unknown" } as any);

      const actType = (parsed.data as any).type;
      if (["call", "email", "text"].includes(actType)) {
        const eventType = actType === "call" ? "call_logged" : actType === "email" ? "email_logged" : "text_logged";
        eventTracker.trackCommunication({
          dealerId: req.params.id,
          type: eventType as any,
          subject: (parsed.data as any).subject,
          notes: (parsed.data as any).notes,
          direction: (parsed.data as any).direction,
          staffUserId: (req.session as any).staffUserId,
        }).catch(err => console.error("[HubSpot] Activity tracking error:", err));
      }

      res.json(activity);
    } catch (error) {
      res.status(500).json({ error: "Failed to add activity" });
    }
  });

  app.get("/api/dealers/:id/rooftops", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const rooftops = await storage.getDealerRooftops(req.params.id);
      res.json(rooftops);
    } catch (error) {
      res.status(500).json({ error: "Failed to get rooftops" });
    }
  });

  app.post("/api/dealers/:id/rooftops", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertDealerRooftopSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const rooftop = await storage.addDealerRooftop(req.params.id, parsed.data as any);
      res.json(rooftop);
    } catch (error) {
      res.status(500).json({ error: "Failed to add rooftop" });
    }
  });

  app.post("/api/dealers/scrape", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const { searchQuery, city, province, maxResults = 50 } = req.body;
      if (!searchQuery) return res.status(400).json({ error: "Search query is required" });
      const apiKey = process.env.APIFY_API_KEY;
      if (!apiKey) return res.status(500).json({ error: "Apify API key not configured" });

      const searchTerms = city ? `${searchQuery} in ${city}${province ? ', ' + province : ''}, Canada` : `${searchQuery} Canada`;

      const actorInput = {
        searchStringsArray: [searchTerms],
        maxCrawledPlacesPerSearch: Math.min(maxResults, 100),
        language: "en",
        countryCode: "ca",
        skipClosedPlaces: true,
      };

      const runResponse = await fetch(
        `https://api.apify.com/v2/acts/compass~crawler-google-places/run-sync-get-dataset-items?token=${apiKey}&timeout=120`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(actorInput),
        }
      );

      if (!runResponse.ok) {
        const errText = await runResponse.text();
        console.error("Apify error:", errText);
        return res.status(500).json({ error: "Apify scrape failed" });
      }

      const results = await runResponse.json() as any[];
      const existingDealers = await storage.getDealers();
      const existingPlaceIds = new Set(existingDealers.filter((d: any) => d.googlePlaceId).map((d: any) => d.googlePlaceId));
      const existingNames = new Set(existingDealers.map((d: any) => d.companyName?.toLowerCase().trim()));

      let imported = 0;
      let skipped = 0;

      for (const place of results) {
        if (!place.title) continue;
        if (place.placeId && existingPlaceIds.has(place.placeId)) { skipped++; continue; }
        if (existingNames.has(place.title?.toLowerCase().trim())) { skipped++; continue; }

        const rawAddr = place.address || "";
        const addressParts = rawAddr.split(", ").filter(Boolean);
        let streetAddr = "", placeCity = "", placeProv = "", postalCode = "";
        const filteredParts = addressParts.filter((p: string) => !p.match(/^Canada$/i));
        if (filteredParts.length >= 3) {
          streetAddr = filteredParts[0] || "";
          placeCity = filteredParts[1] || "";
          const provPostal = filteredParts[2] || "";
          const provMatch = provPostal.match(/^([A-Z]{2})\s+(.*)/);
          if (provMatch) {
            placeProv = provMatch[1];
            postalCode = provMatch[2]?.trim() || "";
          } else {
            placeProv = provPostal.trim();
          }
          if (filteredParts[3]) {
            const extra = filteredParts[3].trim();
            if (extra.match(/^[A-Z]\d[A-Z]\s?\d[A-Z]\d$/i)) postalCode = extra;
          }
        } else if (filteredParts.length === 2) {
          streetAddr = filteredParts[0] || "";
          const provMatch = filteredParts[1].match(/^([A-Z]{2})\s+(.*)/);
          if (provMatch) {
            placeProv = provMatch[1];
            postalCode = provMatch[2]?.trim() || "";
          } else {
            placeCity = filteredParts[1] || "";
          }
        } else if (filteredParts.length === 1) {
          streetAddr = filteredParts[0] || "";
        }

        await storage.createDealer({
          status: "scraped",
          companyName: place.title,
          phone: place.phone || null,
          website: place.website || null,
          address: streetAddr || place.street || rawAddr || null,
          city: placeCity || place.city || null,
          province: placeProv || null,
          postalCode: postalCode || null,
          googlePlaceId: place.placeId || null,
          googleRating: place.totalScore?.toString() || null,
          googleReviewsCount: place.reviewsCount || null,
          businessType: place.categoryName || null,
          googleMapsUrl: place.url || null,
          scrapedAt: new Date(),
          leadSource: "apify-google-maps",
        } as any);
        imported++;
        existingNames.add(place.title.toLowerCase().trim());
        if (place.placeId) existingPlaceIds.add(place.placeId);
      }

      res.json({ imported, skipped, total: results.length });
    } catch (error: any) {
      console.error("Scrape error:", error);
      res.status(500).json({ error: error.message || "Failed to scrape" });
    }
  });

  app.post("/api/dealers/bulk-import", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const { dealers: dealerList } = req.body;
      if (!Array.isArray(dealerList)) return res.status(400).json({ error: "Invalid data" });

      let imported = 0;
      for (const d of dealerList) {
        if (!d.companyName) continue;
        await storage.createDealer({
          status: "scraped",
          companyName: d.companyName,
          phone: d.phone || null,
          email: d.email || null,
          website: d.website || null,
          address: d.address || null,
          city: d.city || null,
          province: d.province || null,
          postalCode: d.postalCode || null,
          leadSource: d.leadSource || "manual-import",
        } as any);
        imported++;
      }
      res.json({ imported });
    } catch (error: any) {
      res.status(500).json({ error: error.message || "Failed to import" });
    }
  });

  app.patch("/api/dealer-rooftops/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const updated = await storage.updateDealerRooftop(req.params.id, req.body);
      if (!updated) return res.status(404).json({ error: "Rooftop not found" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update rooftop" });
    }
  });

  app.delete("/api/dealer-rooftops/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const success = await storage.deleteDealerRooftop(req.params.id);
      if (!success) return res.status(404).json({ error: "Rooftop not found" });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete rooftop" });
    }
  });

  app.get("/api/dealers/:id/orders", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const orders = await storage.getDealerOrders(req.params.id);
      res.json(orders);
    } catch (error) {
      res.status(500).json({ error: "Failed to get dealer orders" });
    }
  });

  app.post("/api/dealers/:id/orders", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = insertDealerOrderSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const order = await storage.addDealerOrder(req.params.id, parsed.data as any);
      res.json(order);
    } catch (error) {
      res.status(500).json({ error: "Failed to add dealer order" });
    }
  });

  app.patch("/api/dealer-orders/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      if (!(await hasPermission(req, "dealers"))) return res.status(403).json({ error: "Insufficient permissions" });
      const parsed = updateDealerOrderSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
      const updated = await storage.updateDealerOrder(req.params.id, parsed.data as any);
      if (!updated) return res.status(404).json({ error: "Order not found" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update dealer order" });
    }
  });

  app.delete("/api/admin/records/:type/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const staffUser = await storage.getStaffUser((req.session as any).staffUserId);
      if (!staffUser || staffUser.role !== "admin") return res.status(403).json({ error: "Admin access required" });

      const { type, id } = req.params;
      let success = false;

      switch (type) {
        case "leads":
          success = await storage.deleteLead(id);
          if (success) broadcast("leads-updated");
          break;
        case "orders":
          success = await storage.deleteOrder(id);
          if (success) broadcast("orders-updated");
          break;
        case "carriers":
          success = await storage.deleteCarrier(id);
          break;
        case "claims":
          success = await storage.deleteClaim(id);
          break;
        case "campaigns":
          success = await storage.deleteCampaign(id);
          break;
        case "tracking":
          success = await storage.deleteTrackingEntry(id);
          break;
        default:
          return res.status(400).json({ error: "Invalid record type" });
      }

      if (!success) return res.status(404).json({ error: "Record not found" });
      res.json({ success: true });
    } catch (error) {
      console.error("Admin delete failed:", error);
      res.status(500).json({ error: "Failed to delete record" });
    }
  });

  app.post("/api/dialpad/webhook", async (req, res) => {
    try {
      const payload = req.body;
      console.log("Dialpad webhook received:", JSON.stringify(payload).slice(0, 500));

      // SMS event detection — text payload, no call state
      const smsText = payload.text || payload.text_content || payload.message;
      if (smsText && !payload.state) {
        try {
          const direction = payload.direction === "outbound" ? "outbound" : "inbound";
          const fromNumber = payload.from_number || "";
          const toNumber = payload.to_number || (Array.isArray(payload.to_numbers) ? payload.to_numbers[0] : "");
          const customerPhone = direction === "inbound" ? fromNumber : toNumber;
          const externalId = payload.id ? String(payload.id) : null;
          const phoneNorm = (customerPhone || "").replace(/\D/g, "").slice(-10);
          if (phoneNorm.length === 10) {
            const p = hvPool();
            // Find matching lead — exact normalized equality (not LIKE, to avoid false suffix matches).
            // Most-recent lead wins when the same phone exists in multiple companies/leads.
            const leadRow = await p.query(
              "SELECT id, company_id FROM hv_leads WHERE REGEXP_REPLACE(COALESCE(phone,''), '[^0-9]', '', 'g') = $1 ORDER BY updated_at DESC NULLS LAST, id DESC LIMIT 1",
              [phoneNorm]
            );
            if (leadRow.rows.length) {
              const lead = leadRow.rows[0];
              // DB-level idempotency via partial unique index on external_id
              await p.query(
                `INSERT INTO hv_sms_messages (company_id, lead_id, phone, phone_normalized, direction, body, external_id, status)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                 ON CONFLICT (external_id) WHERE external_id IS NOT NULL DO NOTHING`,
                [lead.company_id, lead.id, customerPhone, phoneNorm, direction, smsText, externalId, direction === "inbound" ? "received" : "sent"]
              );
            }
            await p.end();
          }
        } catch (smsErr) {
          console.error("Dialpad SMS handler error:", smsErr);
        }
        return res.sendStatus(200);
      }

      const state = payload.state;
      if (state !== "hangup") {
        return res.sendStatus(200);
      }

      const callId = payload.call_id || payload.id;

      if (callId) {
        const existing = await storage.findDialpadCallLogByCallId(Number(callId));
        if (existing) {
          return res.sendStatus(200);
        }
      }

      const direction = payload.direction === "inbound" ? "incoming" : "outgoing";
      const externalNumber = payload.external_number || "";
      const internalNumber = payload.internal_number || "";
      const dateStarted = payload.date_started || null;
      const dateConnected = payload.date_connected || null;
      const dateEnded = payload.date_ended || Date.now();
      const duration = payload.duration || (dateConnected && dateEnded ? Math.round((dateEnded - dateConnected) / 1000) : 0);
      const recordingUrl = payload.recording_url || null;

      const targetId = payload.target?.id || payload.target_id || null;
      const users = await getDialpadUsers();
      const userName = targetId ? findDialpadUserName(targetId, users) : "Unknown";

      const lead = externalNumber ? await storage.findLeadByPhone(externalNumber) : undefined;

      await storage.addDialpadCallLog({
        leadId: lead?.id || null,
        dialpadCallId: callId ? Number(callId) : null,
        direction,
        externalNumber,
        internalNumber,
        dialpadUserId: targetId ? String(targetId) : null,
        dialpadUserName: userName,
        callState: state,
        dateStarted,
        dateConnected,
        dateEnded,
        duration,
        recordingUrl,
        rawPayload: payload,
      });

      if (lead) {
        const durationMin = Math.floor(duration / 60);
        const durationSec = duration % 60;
        const durationStr = durationMin > 0 ? `${durationMin}m ${durationSec}s` : `${durationSec}s`;
        await storage.addLeadActivity(lead.id, {
          type: "dialpad_call",
          description: `[Dialpad ${direction === "incoming" ? "Incoming" : "Outgoing"} Call] ${userName} — ${durationStr}`,
          createdBy: `Dialpad (${userName})`,
        });
        broadcast("leads-updated");
      }

      res.sendStatus(200);
    } catch (error) {
      console.error("Dialpad webhook error:", error);
      res.sendStatus(200);
    }
  });

  app.get("/api/dialpad/call-stats", async (req, res) => {
    try {
      if (!(await hasPermission(req, "leads"))) return res.status(403).json({ error: "Forbidden" });

      const now = new Date();
      const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const dayOfWeek = now.getDay();
      const weekStart = new Date(todayStart);
      weekStart.setDate(weekStart.getDate() - (dayOfWeek === 0 ? 6 : dayOfWeek - 1));
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

      const monthStartMs = monthStart.getTime();
      const dialpadLogs = await db.select({
        direction: dialpadCallLogs.direction,
        dialpadUserName: dialpadCallLogs.dialpadUserName,
        dateStarted: dialpadCallLogs.dateStarted,
        duration: dialpadCallLogs.duration,
      }).from(dialpadCallLogs).where(
        gte(dialpadCallLogs.dateStarted, monthStartMs)
      );

      const manualCalls = await db.select({
        type: leadActivities.type,
        createdBy: leadActivities.createdBy,
        createdAt: leadActivities.createdAt,
      }).from(leadActivities).where(
        and(
          eq(leadActivities.type, "call"),
          gte(leadActivities.createdAt, monthStart)
        )
      );

      const aggregate = (startMs: number) => {
        const filteredDialpad = dialpadLogs.filter(l => l.dateStarted && l.dateStarted >= startMs);
        const filteredManual = manualCalls.filter(l => l.createdAt && new Date(l.createdAt).getTime() >= startMs);

        const incoming: Record<string, number> = {};
        const outgoing: Record<string, number> = {};
        for (const log of filteredDialpad) {
          const user = log.dialpadUserName || "Unknown";
          if (log.direction === "incoming") {
            incoming[user] = (incoming[user] || 0) + 1;
          } else if (log.direction === "outgoing") {
            outgoing[user] = (outgoing[user] || 0) + 1;
          }
        }

        for (const call of filteredManual) {
          const user = call.createdBy || "Unknown";
          outgoing[user] = (outgoing[user] || 0) + 1;
        }

        return {
          incoming: Object.entries(incoming).map(([name, count]) => ({ name, count })),
          outgoing: Object.entries(outgoing).map(([name, count]) => ({ name, count })),
          totalIncoming: Object.values(incoming).reduce((a, b) => a + b, 0),
          totalOutgoing: Object.values(outgoing).reduce((a, b) => a + b, 0),
          manualCalls: filteredManual.length,
        };
      };

      res.json({
        today: aggregate(todayStart.getTime()),
        week: aggregate(weekStart.getTime()),
        month: aggregate(monthStartMs),
      });
    } catch (error) {
      console.error("Dialpad stats error:", error);
      res.status(500).json({ error: "Failed to fetch stats" });
    }
  });

  app.get("/api/dialpad/call-logs/:leadId", async (req, res) => {
    try {
      const staffUserId = (req.session as any)?.staffUserId;
      if (!staffUserId) return res.status(401).json({ error: "Unauthorized" });
      const lead = await storage.getLead(req.params.leadId);
      const logs = await storage.getDialpadCallLogs(req.params.leadId, lead?.phone || undefined);
      res.json(logs);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch call logs" });
    }
  });

  app.patch("/api/dialpad/call-logs/:id/notes", async (req, res) => {
    try {
      const staffUserId = (req.session as any)?.staffUserId;
      if (!staffUserId) return res.status(401).json({ error: "Unauthorized" });
      const { notes } = req.body;
      const updated = await storage.updateDialpadCallLogNotes(req.params.id, notes || "");
      if (!updated) return res.status(404).json({ error: "Call log not found" });
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Failed to update notes" });
    }
  });

  app.post("/api/dialpad/setup", async (req, res) => {
    try {
      const staffUserId = (req.session as any)?.staffUserId;
      if (!staffUserId) return res.status(401).json({ error: "Unauthorized" });
      const domain = process.env.REPLIT_DOMAINS?.split(",")[0] || req.headers.host;
      const webhookUrl = `https://${domain}/api/dialpad/webhook`;
      const result = await setupDialpadWebhook(webhookUrl);
      res.json({ success: true, webhookUrl, ...result });
    } catch (error: any) {
      console.error("Dialpad setup error:", error);
      res.status(500).json({ error: error.message || "Failed to setup Dialpad" });
    }
  });

  app.get("/api/dialpad/status", async (req, res) => {
    try {
      const staffUserId = (req.session as any)?.staffUserId;
      if (!staffUserId) return res.status(401).json({ error: "Unauthorized" });
      const hasKey = !!process.env.DIALPAD_API_KEY;
      const users = hasKey ? await getDialpadUsers() : [];
      res.json({ connected: hasKey, users });
    } catch (error) {
      res.json({ connected: false, users: [], error: "Failed to check status" });
    }
  });

  app.post("/api/dialpad/import-history", async (req, res) => {
    try {
      const staffUserId = (req.session as any)?.staffUserId;
      if (!staffUserId) return res.status(401).json({ error: "Unauthorized" });

      const dialpadUsers = [
        { id: 6747752772149248, name: "Aun Sayyed" },
        { id: 6654017920049152, name: "Faaz Qureshi" },
      ];

      let imported = 0;
      let skipped = 0;
      let matched = 0;

      for (const du of dialpadUsers) {
        console.log(`Importing historical calls for ${du.name}...`);
        try {
          const records = await fetchHistoricalCalls(du.id, du.name, 90);
          console.log(`Got ${records.length} records for ${du.name}`);

          for (const record of records) {
            if (record.dialpadCallId) {
              const existing = await storage.findDialpadCallLogByCallId(record.dialpadCallId);
              if (existing) { skipped++; continue; }
            }

            const lead = record.externalNumber ? await storage.findLeadByPhone(record.externalNumber) : undefined;
            record.leadId = lead?.id || null;

            await storage.addDialpadCallLog(record);
            imported++;

            if (lead) {
              matched++;
              const durationMin = Math.floor((record.duration || 0) / 60);
              const durationSec = (record.duration || 0) % 60;
              const durationStr = durationMin > 0 ? `${durationMin}m ${durationSec}s` : `${durationSec}s`;
              const dir = record.direction === "incoming" ? "Incoming" : "Outgoing";
              const cat = record.callState || "";
              await storage.addLeadActivity(lead.id, {
                type: "dialpad_call",
                description: `[Dialpad ${dir} ${cat !== "hangup" ? `(${cat}) ` : ""}Call] ${du.name} — ${durationStr}`,
                createdBy: `Dialpad (${du.name})`,
              });
            }
          }
        } catch (err: any) {
          console.error(`Failed to import calls for ${du.name}:`, err.message);
        }
      }

      broadcast("leads-updated");
      res.json({ success: true, imported, skipped, matched });
    } catch (error: any) {
      console.error("Dialpad import error:", error);
      res.status(500).json({ error: error.message || "Failed to import history" });
    }
  });

  // ============ CARRIER PORTAL AUTH ============

  app.post("/api/carrier/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      if (!email || !password) return res.status(400).json({ error: "Email and password required" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        "SELECT id, company_name, contact_email, carrier_password FROM carriers WHERE contact_email = $1 AND on_nitro_connect = true AND active = true",
        [email.toLowerCase().trim()]
      );
      p.end();
      if (result.rows.length === 0) return res.status(401).json({ error: "Invalid credentials or not a NitroConnect carrier" });
      const carrier = result.rows[0];
      if (!carrier.carrier_password) return res.status(401).json({ error: "Account not set up. Contact Nitro Auto Transport." });
      const bcrypt = await import("bcryptjs");
      const valid = await bcrypt.default.compare(password, carrier.carrier_password);
      if (!valid) return res.status(401).json({ error: "Invalid credentials" });
      (req.session as any).carrierId = carrier.id;
      (req.session as any).carrierEmail = carrier.contact_email;
      (req.session as any).carrierName = carrier.company_name;
      res.json({ success: true, companyName: carrier.company_name });
    } catch (error: any) {
      console.error("Carrier login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.get("/api/carrier/me", async (req, res) => {
    const carrierId = (req.session as any)?.carrierId;
    if (!carrierId) return res.status(401).json({ error: "Not authenticated" });
    res.json({
      carrierId,
      contactEmail: (req.session as any).carrierEmail,
      companyName: (req.session as any).carrierName,
    });
  });

  app.post("/api/carrier/logout", (req, res) => {
    delete (req.session as any)?.carrierId;
    delete (req.session as any)?.carrierEmail;
    delete (req.session as any)?.carrierName;
    res.json({ success: true });
  });

  app.get("/api/carrier/my-bids", async (req, res) => {
    const carrierId = (req.session as any)?.carrierId;
    if (!carrierId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT cb.id, cb.bid_amount, cb.booking_fee, cb.net_payable, cb.pickup_date, cb.status, cb.notes, cb.created_at,
                o.order_number, o.pickup_city, o.dropoff_city, o.year, o.make, o.model, o.vehicle_type, o.gate_pass_url
         FROM carrier_bids cb
         JOIN orders o ON o.id = cb.order_id::text
         WHERE cb.carrier_id::text = $1
         ORDER BY cb.created_at DESC`,
        [carrierId]
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        bidAmount: r.bid_amount,
        bookingFee: r.booking_fee,
        netPayable: r.net_payable,
        pickupDate: r.pickup_date,
        status: r.status,
        notes: r.notes,
        createdAt: r.created_at,
        orderNumber: r.order_number,
        route: `${r.pickup_city} → ${r.dropoff_city}`,
        year: r.year,
        make: r.make,
        model: r.model,
        vehicleType: r.vehicle_type,
        gatePassUrl: r.gate_pass_url || null,
      })));
    } catch (error: any) {
      console.error("My bids error:", error);
      res.status(500).json({ error: "Failed to load bids" });
    }
  });

  // Gate pass upload (dealer → order → visible to carrier)
  app.post("/api/orders/:id/gatepass", async (req, res) => {
    const staffUser = (req.session as any)?.staffUser;
    const dealerUser = (req.session as any)?.dealerUser;
    if (!staffUser && !dealerUser) return res.status(401).json({ error: "Not authenticated" });
    try {
      const maxSize = 10 * 1024 * 1024;
      const chunks: Buffer[] = [];
      let totalSize = 0;
      req.on("data", (chunk: Buffer) => {
        totalSize += chunk.length;
        if (totalSize > maxSize) { res.status(413).json({ error: "File too large (max 10MB)" }); req.destroy(); return; }
        chunks.push(chunk);
      });
      req.on("end", async () => {
        if (res.headersSent) return;
        const buffer = Buffer.concat(chunks);
        const rawName = String(req.headers["x-filename"] || "gatepass.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
        const ext = rawName.split(".").pop()?.toLowerCase() || "";
        const allowedExts = ["pdf", "jpg", "jpeg", "png"];
        if (!allowedExts.includes(ext)) return res.status(400).json({ error: "Only PDF, JPG, PNG files allowed" });
        const fileName = `gatepass-${req.params.id}-${Date.now()}.${ext}`;
        const fs = await import("fs");
        const pathMod = await import("path");
        const uploadDir = pathMod.join(process.cwd(), "uploads", "gatepasses");
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
        fs.writeFileSync(pathMod.join(uploadDir, fileName), buffer);
        const fileUrl = `/uploads/gatepasses/${fileName}`;
        const { Pool } = await import("pg");
        const p = new Pool({ connectionString: process.env.DATABASE_URL });
        await p.query(`UPDATE orders SET gate_pass_url = $1 WHERE id = $2`, [fileUrl, req.params.id]);
        p.end();
        res.json({ url: fileUrl });
      });
    } catch (error: any) {
      console.error("Gate pass upload error:", error);
      res.status(500).json({ error: "Failed to upload gate pass" });
    }
  });

  app.delete("/api/orders/:id/gatepass", async (req, res) => {
    const staffUser = (req.session as any)?.staffUser;
    const dealerUser = (req.session as any)?.dealerUser;
    if (!staffUser && !dealerUser) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query(`UPDATE orders SET gate_pass_url = NULL WHERE id = $1`, [req.params.id]);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to remove gate pass" });
    }
  });

  // ============ PUBLIC DEALER JOB BOARD API (for Freight Connect) ============

  app.get("/api/public/dealer-jobboard", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT o.id, o.order_number, o.pickup_address, o.pickup_city, o.dropoff_address, o.dropoff_city,
                o.vehicle_type, o.year, o.make, o.model, o.vin,
                o.total, o.subtotal, o.status, o.created_at,
                d.company_name as dealer_name,
                (SELECT COUNT(*) FROM carrier_bids cb WHERE cb.order_id::text = o.id) as bid_count
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id::text
         WHERE o.dealer_id IS NOT NULL AND o.status IN ('quoted', 'pending_price', 'placed')
         ORDER BY o.created_at DESC`
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        orderNumber: r.order_number,
        route: `${r.pickup_city} → ${r.dropoff_city}`,
        pickupAddress: r.pickup_address,
        pickupCity: r.pickup_city,
        dropoffAddress: r.dropoff_address,
        dropoffCity: r.dropoff_city,
        vehicleType: r.vehicle_type,
        year: r.year,
        make: r.make,
        model: r.model,
        vin: r.vin,
        total: r.total,
        subtotal: r.subtotal,
        status: r.status,
        dealerName: r.dealer_name,
        bidCount: parseInt(r.bid_count) || 0,
        createdAt: r.created_at,
      })));
    } catch (error: any) {
      console.error("Public dealer jobboard error:", error);
      res.status(500).json({ error: "Failed to load dealer job board" });
    }
  });

  app.options("/api/public/dealer-jobboard", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  app.post("/api/public/dealer-bid", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    try {
      const { orderId, orderNumber, carrierId, carrierName, bidAmount, pickupDate, notes } = req.body;
      if (!bidAmount) return res.status(400).json({ error: "Bid amount required" });
      if (!orderId && !orderNumber) return res.status(400).json({ error: "Order ID or order number required" });
      const amount = parseFloat(bidAmount);
      if (isNaN(amount) || amount <= 0) return res.status(400).json({ error: "Invalid bid amount" });
      const bookingFee = amount <= 500 ? 30 : amount <= 1000 ? 60 : amount <= 1500 ? 85 : 100;
      const netPayable = Math.max(0, amount - bookingFee);
      const { Pool } = await import("pg");
      const crypto = await import("crypto");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      let resolvedOrderId = orderId;
      if (!resolvedOrderId && orderNumber) {
        const lookup = await p.query("SELECT id FROM orders WHERE order_number = $1", [String(orderNumber)]);
        if (lookup.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
        resolvedOrderId = lookup.rows[0].id;
      }

      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      let cId = carrierId;
      if (!cId || !uuidRegex.test(cId)) {
        if (carrierName) {
          const carrierLookup = await p.query("SELECT id FROM carriers WHERE company_name ILIKE $1 OR contact_name ILIKE $1 LIMIT 1", [carrierName]);
          cId = carrierLookup.rows[0]?.id || crypto.randomUUID();
        } else {
          cId = crypto.randomUUID();
        }
      }

      let oId = resolvedOrderId;
      if (!uuidRegex.test(oId)) {
        const orderLookup = await p.query("SELECT id FROM orders WHERE id = $1 OR order_number = $1", [oId]);
        if (orderLookup.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
        oId = orderLookup.rows[0].id;
      }

      const result = await p.query(
        `INSERT INTO carrier_bids (order_id, carrier_id, bid_amount, booking_fee, net_payable, pickup_date, notes)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7) RETURNING *`,
        [oId, cId, amount, bookingFee, netPayable, pickupDate || null, notes || (carrierName ? `Bid from ${carrierName}` : null)]
      );
      p.end();
      res.json({ success: true, bid: result.rows[0] });
    } catch (error: any) {
      console.error("Public dealer bid error:", error);
      res.status(500).json({ error: error.message || "Failed to submit bid" });
    }
  });

  app.options("/api/public/dealer-bid", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  // ============ CARRIER BIDDING SYSTEM ============

  app.get("/api/carrier/jobboard", async (req, res) => {
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT o.id, o.order_number, o.pickup_city, o.dropoff_city, o.vehicle_type, o.year, o.make, o.model,
                o.total, o.status, o.created_at,
                (SELECT COUNT(*) FROM carrier_bids cb WHERE cb.order_id::text = o.id) as bid_count
         FROM orders o
         WHERE o.dealer_id IS NOT NULL AND o.status IN ('quoted', 'pending_price', 'placed')
         ORDER BY o.created_at DESC`
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        orderNumber: r.order_number,
        route: `${r.pickup_city || 'TBD'} → ${r.dropoff_city || 'TBD'}`,
        pickupCity: r.pickup_city,
        dropoffCity: r.dropoff_city,
        vehicleType: r.vehicle_type,
        year: r.year,
        make: r.make,
        model: r.model,
        bidCount: parseInt(r.bid_count) || 0,
        createdAt: r.created_at,
      })));
    } catch (error: any) {
      console.error("Job board error:", error);
      res.status(500).json({ error: "Failed to load job board" });
    }
  });

  app.post("/api/carrier/bids", async (req, res) => {
    try {
      const { orderId, carrierId, bidAmount, pickupDate, notes } = req.body;
      if (!orderId || !carrierId || !bidAmount) return res.status(400).json({ error: "Order ID, carrier ID, and bid amount required" });

      const amount = parseFloat(bidAmount);
      const bookingFee = amount < 500 ? 60 : 100;
      const netPayable = amount - bookingFee;

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `INSERT INTO carrier_bids (order_id, carrier_id, bid_amount, booking_fee, net_payable, pickup_date, notes)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7) RETURNING *`,
        [orderId, carrierId, amount, bookingFee, netPayable, pickupDate || null, notes || null]
      );
      p.end();
      res.json(result.rows[0]);
    } catch (error: any) {
      console.error("Bid submission error:", error);
      res.status(500).json({ error: "Failed to submit bid" });
    }
  });

  app.get("/api/carrier/bids/:orderId", async (req, res) => {
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT cb.*, c.company_name as carrier_name, c.rating_on_time_pickup, c.rating_on_time_delivery,
                c.rating_communication, c.rating_damage_free
         FROM carrier_bids cb
         LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
         WHERE cb.order_id::text = $1
         ORDER BY cb.created_at DESC`,
        [req.params.orderId]
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        orderId: r.order_id,
        carrierId: r.carrier_id,
        carrierName: r.carrier_name || 'Unknown Carrier',
        bidAmount: r.bid_amount,
        bookingFee: r.booking_fee,
        netPayable: r.net_payable,
        pickupDate: r.pickup_date,
        notes: r.notes,
        status: r.status,
        createdAt: r.created_at,
        ratings: {
          onTimePickup: r.rating_on_time_pickup,
          onTimeDelivery: r.rating_on_time_delivery,
          communication: r.rating_communication,
          damageFree: r.rating_damage_free,
        },
      })));
    } catch (error: any) {
      console.error("Get bids error:", error);
      res.status(500).json({ error: "Failed to load bids" });
    }
  });

  app.get("/api/dealer/orders/:orderId/bids", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderCheck = await p.query("SELECT id FROM orders WHERE id = $1 AND dealer_id = $2", [req.params.orderId, dealerId]);
      if (orderCheck.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }

      const result = await p.query(
        `SELECT cb.id, cb.bid_amount, cb.booking_fee, cb.net_payable, cb.pickup_date, cb.status, cb.notes, cb.created_at,
                c.company_name as carrier_name
         FROM carrier_bids cb
         LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
         WHERE cb.order_id::text = $1
         ORDER BY cb.bid_amount ASC`,
        [req.params.orderId]
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        carrierName: r.carrier_name || (r.notes?.startsWith('Bid from ') ? r.notes.replace('Bid from ', '') : 'External Carrier'),
        bidAmount: r.bid_amount,
        bookingFee: r.booking_fee,
        netPayable: r.net_payable,
        pickupDate: r.pickup_date,
        status: r.status,
        createdAt: r.created_at,
      })));
    } catch (error: any) {
      console.error("Dealer bids error:", error);
      res.status(500).json({ error: "Failed to load bids" });
    }
  });

  app.post("/api/carrier/bids/:bidId/accept", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("UPDATE carrier_bids SET status = 'accepted' WHERE id = $1", [req.params.bidId]);
      const bid = await p.query("SELECT order_id FROM carrier_bids WHERE id::text = $1", [req.params.bidId]);
      if (bid.rows[0]) {
        await p.query("UPDATE carrier_bids SET status = 'rejected' WHERE order_id = $1 AND id::text != $2 AND status = 'pending'", [bid.rows[0].order_id, req.params.bidId]);
      }
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to accept bid" });
    }
  });

  app.get("/api/internal/dealer-orders-with-bids", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT o.id, o.order_number, o.pickup_city, o.dropoff_city, o.vehicle_type,
                o.year, o.make, o.model, o.vin, o.total, o.subtotal, o.status, o.created_at,
                o.dealer_id,
                o.name as customer_name, o.email as customer_email,
                d.company_name as dealer_name,
                d.stripe_payment_method_id IS NOT NULL as dealer_bank_linked,
                d.stripe_pm_last4 as dealer_bank_last4,
                d.stripe_pm_bank_name as dealer_bank_name,
                (SELECT json_agg(json_build_object(
                  'id', cb.id, 'carrierName', c.company_name, 'bidAmount', cb.bid_amount,
                  'bookingFee', cb.booking_fee, 'netPayable', cb.net_payable,
                  'pickupDate', cb.pickup_date, 'status', cb.status, 'notes', cb.notes, 'createdAt', cb.created_at
                ) ORDER BY cb.created_at DESC)
                FROM carrier_bids cb LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
                WHERE cb.order_id::text = o.id) as bids
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id::text
         WHERE o.dealer_id IS NOT NULL
         ORDER BY o.created_at DESC`
      );
      p.end();
      res.json(result.rows.map((r: any) => ({
        id: r.id,
        orderNumber: r.order_number,
        route: `${r.pickup_city || ''} → ${r.dropoff_city || ''}`,
        pickupCity: r.pickup_city,
        dropoffCity: r.dropoff_city,
        vehicleType: r.vehicle_type,
        year: r.year,
        make: r.make,
        model: r.model,
        vin: r.vin,
        total: r.total,
        subtotal: r.subtotal,
        status: r.status,
        customerName: r.customer_name,
        dealerName: r.dealer_name,
        dealerId: r.dealer_id,
        dealerBankLinked: r.dealer_bank_linked,
        dealerBankLast4: r.dealer_bank_last4,
        dealerBankName: r.dealer_bank_name,
        bids: (r.bids || []).map((b: any) => ({
          ...b,
          carrierName: b.carrierName || (b.notes?.startsWith('Bid from ') ? b.notes.replace('Bid from ', '') : 'External Carrier'),
        })),
        createdAt: r.created_at,
      })));
    } catch (error: any) {
      console.error("Internal dealer orders error:", error);
      res.status(500).json({ error: "Failed to load dealer orders" });
    }
  });

  // ===== Market Price Data API (internal staff) =====
  app.get("/api/internal/market-price-data", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query("SELECT * FROM market_price_data ORDER BY move_date DESC, created_at DESC");
      p.end();
      res.json(result.rows);
    } catch (error: any) {
      console.error("Market price data error:", error);
      res.status(500).json({ error: "Failed to load market price data" });
    }
  });

  app.post("/api/internal/market-price-data", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { originCity, originProvince, destinationCity, destinationProvince, vehicleType, price, moveDate, carrierName, notes } = req.body;
      if (!originCity || !destinationCity || !price) return res.status(400).json({ error: "Missing required fields" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query(
        `INSERT INTO market_price_data (origin_city, origin_province, destination_city, destination_province, vehicle_type, price, move_date, carrier_name, notes, entered_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [originCity.trim(), originProvince || "", destinationCity.trim(), destinationProvince || "", vehicleType || "sedan", parseFloat(price), moveDate || new Date().toISOString().slice(0, 10), carrierName || "", notes || "", (req.session as any).staffUserId]
      );
      p.end();
      res.json({ ok: true });
    } catch (error: any) {
      console.error("Add market price error:", error);
      res.status(500).json({ error: "Failed to add entry" });
    }
  });

  // ===== Internal Payments Dashboard =====
  app.get("/api/internal/payments", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const result = await p.query(
        `SELECT
           o.id, o.order_number, o.pickup_city, o.dropoff_city,
           o.year, o.make, o.model, o.vin,
           o.payment_status, o.paid_at, o.created_at,
           o.stripe_checkout_session_id, o.stripe_payment_intent_id,
           o.platform_fee, o.bid_fee, o.carrier_payout,
           o.total, o.subtotal,
           d.company_name as dealer_name,
           cb.bid_amount as accepted_bid_amount,
           cb.booking_fee as accepted_booking_fee,
           c.company_name as carrier_name
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id::text
         LEFT JOIN carrier_bids cb ON cb.order_id::text = o.id AND cb.status = 'accepted'
         LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
         WHERE o.dealer_id IS NOT NULL
           AND o.payment_status IS NOT NULL
         ORDER BY COALESCE(o.paid_at, o.created_at) DESC`
      );
      p.end();

      const stripe = await getUncachableStripeClient();

      const payments = await Promise.all(result.rows.map(async (r: any) => {
        const transportRate = parseFloat(r.accepted_bid_amount || r.subtotal || r.total || 0);
        const platformFee = parseFloat(r.platform_fee || (transportRate <= 500 ? 5 : transportRate <= 1000 ? 8 : 10));
        const bidFee = parseFloat(r.bid_fee || r.accepted_booking_fee || (transportRate <= 500 ? 30 : transportRate <= 1000 ? 60 : transportRate <= 1500 ? 85 : 100));
        const carrierPayout = parseFloat(r.carrier_payout || Math.max(0, transportRate - platformFee - bidFee));

        const hstRate = 0.13;
        const dealerJobCost = transportRate;
        const dealerHst = Math.round((dealerJobCost + platformFee) * hstRate * 100) / 100;
        const dealerTotal = dealerJobCost + platformFee + dealerHst;

        const carrierHstPaid = Math.round(carrierPayout * hstRate * 100) / 100;

        // Stripe fee (estimate 0.8% for ACSS debit, actual fetched for paid)
        let stripeFee = Math.round(dealerTotal * 0.008 * 100) / 100;
        let stripePaymentId = r.stripe_payment_intent_id || r.stripe_checkout_session_id || null;

        if (r.payment_status === "paid" && r.stripe_payment_intent_id) {
          try {
            const pi = await stripe.paymentIntents.retrieve(r.stripe_payment_intent_id, { expand: ["latest_charge.balance_transaction"] });
            const charge = (pi as any).latest_charge;
            if (charge?.balance_transaction?.fee) {
              stripeFee = charge.balance_transaction.fee / 100;
            }
            stripePaymentId = r.stripe_payment_intent_id;
          } catch (_) { /* keep estimate */ }
        }

        const hstSurplus = dealerHst - carrierHstPaid;
        const transactionProfit = (dealerJobCost + platformFee) - carrierPayout - stripeFee;

        return {
          id: r.id,
          orderNumber: r.order_number,
          dealerName: r.dealer_name || "Unknown Dealer",
          carrierName: r.carrier_name || "Unassigned",
          route: `${r.pickup_city || "?"} → ${r.dropoff_city || "?"}`,
          vehicle: `${r.year || ""} ${r.make || ""} ${r.model || ""}`.trim(),
          vin: r.vin,
          paymentStatus: r.payment_status,
          paidAt: r.paid_at,
          createdAt: r.created_at,
          stripePaymentId,
          dealer: {
            jobCost: dealerJobCost,
            platformFee,
            hst: dealerHst,
            total: dealerTotal,
          },
          carrier: {
            jobCost: carrierPayout,
            bookingFeeDeducted: bidFee,
            hstPaid: carrierHstPaid,
          },
          nitro: {
            hstSurplus,
            stripeFee,
            transactionProfit,
          },
        };
      }));

      res.json(payments);
    } catch (error: any) {
      console.error("Internal payments error:", error);
      res.status(500).json({ error: "Failed to load payments" });
    }
  });

  app.delete("/api/internal/market-price-data/:id", async (req, res) => {
    try {
      if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      await p.query("DELETE FROM market_price_data WHERE id = $1", [req.params.id]);
      p.end();
      res.json({ ok: true });
    } catch (error: any) {
      console.error("Delete market price error:", error);
      res.status(500).json({ error: "Failed to delete" });
    }
  });

  // ===== Public Market Price API =====
  const geocodeCache: Record<string, { lat: number; lng: number } | null> = {};

  async function geocodeCity(city: string): Promise<{ lat: number; lng: number } | null> {
    const key = city.toLowerCase().trim();
    if (key in geocodeCache) return geocodeCache[key];
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return null;
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(city + ", Canada")}&key=${apiKey}`;
      const resp = await fetch(url);
      const data = await resp.json() as any;
      if (data.results && data.results.length > 0) {
        const loc = data.results[0].geometry.location;
        geocodeCache[key] = { lat: loc.lat, lng: loc.lng };
        return geocodeCache[key];
      }
    } catch (e) {
      console.error("Geocode error for", city, e);
    }
    geocodeCache[key] = null;
    return null;
  }

  function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const R = 6371;
    const dLat = (b.lat - a.lat) * Math.PI / 180;
    const dLng = (b.lng - a.lng) * Math.PI / 180;
    const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
  }

  function buildLaneResponse(rows: any[]) {
    const maxMoves = Math.max(...rows.map((r: any) => r.move_count), 1);
    return rows.map((r: any) => {
      const moveCount = r.move_count;
      let confidence = Math.min(100, Math.round((moveCount / Math.max(maxMoves, 10)) * 100));
      if (moveCount >= 20) confidence = Math.max(confidence, 90);
      else if (moveCount >= 10) confidence = Math.max(confidence, 70);
      else if (moveCount >= 5) confidence = Math.max(confidence, 50);
      else if (moveCount >= 3) confidence = Math.max(confidence, 30);
      else confidence = Math.max(confidence, 10);
      return {
        lane: `${r.origin_city} → ${r.destination_city}`,
        originCity: r.origin_city,
        originProvince: r.origin_province,
        destinationCity: r.destination_city,
        destinationProvince: r.destination_province,
        vehicleType: r.vehicle_type,
        avgPrice: parseFloat(r.avg_price),
        minPrice: parseFloat(r.min_price),
        maxPrice: parseFloat(r.max_price),
        moveCount,
        confidence,
        recentMoves: (r.recent_moves || []).slice(0, 5),
        matchType: r.match_type || "exact",
        originDistance: r.origin_distance_km != null ? Math.round(r.origin_distance_km) : 0,
        destinationDistance: r.destination_distance_km != null ? Math.round(r.destination_distance_km) : 0,
      };
    });
  }

  app.get("/api/public/market-prices", async (_req, res) => {
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT origin_city, origin_province, destination_city, destination_province, vehicle_type,
                COUNT(*)::int as move_count,
                ROUND(AVG(price)::numeric, 2) as avg_price,
                MIN(price)::numeric as min_price,
                MAX(price)::numeric as max_price,
                json_agg(json_build_object('price', price, 'moveDate', move_date, 'vehicleType', vehicle_type) ORDER BY move_date DESC) as recent_moves
         FROM market_price_data
         GROUP BY LOWER(origin_city), origin_city, origin_province, LOWER(destination_city), destination_city, destination_province, vehicle_type
         ORDER BY move_count DESC, avg_price DESC`
      );
      p.end();
      res.json(buildLaneResponse(result.rows));
    } catch (error: any) {
      console.error("Public market prices error:", error);
      res.status(500).json({ error: "Failed to load market prices" });
    }
  });

  app.get("/api/public/market-prices/search", async (req, res) => {
    try {
      const { origin, destination, vehicleType } = req.query as { origin?: string; destination?: string; vehicleType?: string };
      if (!origin && !destination) return res.status(400).json({ error: "Provide origin or destination" });

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const allLanes = await p.query(
        `SELECT origin_city, origin_province, destination_city, destination_province, vehicle_type,
                COUNT(*)::int as move_count,
                ROUND(AVG(price)::numeric, 2) as avg_price,
                MIN(price)::numeric as min_price,
                MAX(price)::numeric as max_price,
                json_agg(json_build_object('price', price, 'moveDate', move_date, 'vehicleType', vehicle_type) ORDER BY move_date DESC) as recent_moves
         FROM market_price_data
         GROUP BY LOWER(origin_city), origin_city, origin_province, LOWER(destination_city), destination_city, destination_province, vehicle_type
         ORDER BY move_count DESC, avg_price DESC`
      );
      p.end();

      const searchOriginCoord = origin ? await geocodeCity(origin) : null;
      const searchDestCoord = destination ? await geocodeCity(destination) : null;

      const uniqueCities = new Set<string>();
      for (const r of allLanes.rows) {
        uniqueCities.add(`${r.origin_city}, ${r.origin_province}`);
        uniqueCities.add(`${r.destination_city}, ${r.destination_province}`);
      }
      const cityCoords: Record<string, { lat: number; lng: number } | null> = {};
      await Promise.all(
        Array.from(uniqueCities).map(async (c) => {
          cityCoords[c] = await geocodeCity(c);
        })
      );

      const RADIUS_KM = 50;
      const results: any[] = [];

      for (const r of allLanes.rows) {
        if (vehicleType && r.vehicle_type !== vehicleType) continue;

        const oKey = `${r.origin_city}, ${r.origin_province}`;
        const dKey = `${r.destination_city}, ${r.destination_province}`;
        const oCoord = cityCoords[oKey];
        const dCoord = cityCoords[dKey];

        let forwardOriginDist = Infinity, forwardDestDist = Infinity;
        let reverseOriginDist = Infinity, reverseDestDist = Infinity;

        if (searchOriginCoord && oCoord) forwardOriginDist = haversineKm(searchOriginCoord, oCoord);
        if (searchDestCoord && dCoord) forwardDestDist = haversineKm(searchDestCoord, dCoord);
        if (searchOriginCoord && dCoord) reverseOriginDist = haversineKm(searchOriginCoord, dCoord);
        if (searchDestCoord && oCoord) reverseDestDist = haversineKm(searchDestCoord, oCoord);

        const forwardMatch = (
          (!searchOriginCoord || forwardOriginDist <= RADIUS_KM) &&
          (!searchDestCoord || forwardDestDist <= RADIUS_KM)
        );
        const reverseMatch = (
          (!searchOriginCoord || reverseOriginDist <= RADIUS_KM) &&
          (!searchDestCoord || reverseDestDist <= RADIUS_KM)
        );

        if (forwardMatch) {
          const matchType = (forwardOriginDist < 5 && forwardDestDist < 5) ? "exact" : "nearby";
          results.push({
            ...r,
            match_type: matchType,
            direction: "forward",
            origin_distance_km: forwardOriginDist === Infinity ? 0 : forwardOriginDist,
            destination_distance_km: forwardDestDist === Infinity ? 0 : forwardDestDist,
          });
        } else if (reverseMatch) {
          const matchType = (reverseOriginDist < 5 && reverseDestDist < 5) ? "exact" : "nearby";
          results.push({
            ...r,
            match_type: matchType,
            direction: "reverse",
            origin_distance_km: reverseOriginDist === Infinity ? 0 : reverseOriginDist,
            destination_distance_km: reverseDestDist === Infinity ? 0 : reverseDestDist,
          });
        }
      }

      results.sort((a, b) => {
        const aDist = (a.origin_distance_km || 0) + (a.destination_distance_km || 0);
        const bDist = (b.origin_distance_km || 0) + (b.destination_distance_km || 0);
        return aDist - bDist;
      });

      const firstLane = results[0];
      let routeOrigin = origin || "";
      let routeDest = destination || "";
      if (!routeOrigin && firstLane) routeOrigin = `${firstLane.origin_city}, ${firstLane.origin_province}`;
      if (!routeDest && firstLane) routeDest = `${firstLane.destination_city}, ${firstLane.destination_province}`;

      res.json({
        lanes: buildLaneResponse(results),
        route: {
          origin: routeOrigin,
          destination: routeDest,
          originCoord: searchOriginCoord,
          destinationCoord: searchDestCoord,
        },
      });
    } catch (error: any) {
      console.error("Market price search error:", error);
      res.status(500).json({ error: "Failed to search market prices" });
    }
  });

  // ===== Carrier Status Updates (from Freight Connect) =====
  app.post("/api/public/update-order-status", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    try {
      const { orderNumber, status, carrierName } = req.body;
      if (!orderNumber || !status) {
        return res.status(400).json({ error: "orderNumber and status required" });
      }
      const validStatuses = ["picked_up", "dispatched", "delivered"];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(", ")}` });
      }
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderCheck = await p.query("SELECT id, status FROM orders WHERE order_number = $1", [orderNumber]);
      if (orderCheck.rows.length === 0) {
        p.end();
        return res.status(404).json({ error: "Order not found" });
      }
      const extraSets: string[] = [];
      const extraVals: any[] = [];
      if (status === "picked_up" || status === "dispatched") {
        extraSets.push(`dispatch_stage = 'picked_up'`);
        extraSets.push(`status = 'dispatched'`);
      } else if (status === "delivered") {
        extraSets.push(`dispatch_stage = 'delivered'`);
        extraSets.push(`status = 'delivered'`);
        extraSets.push(`delivered_at = NOW()`);
      }
      if (extraSets.length > 0) {
        await p.query(`UPDATE orders SET ${extraSets.join(", ")} WHERE order_number = $1`, [orderNumber]);
      }
      p.end();
      console.log(`Order ${orderNumber} status updated to ${status} by carrier ${carrierName || "unknown"}`);
      res.json({ ok: true, orderNumber, status });
    } catch (error: any) {
      console.error("Update order status error:", error);
      res.status(500).json({ error: "Failed to update status" });
    }
  });

  app.options("/api/public/update-order-status", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  // ===== Carrier Location Tracking =====
  // ── Live location sharing kill switch ──
  // Set to true to re-enable real-time carrier GPS sharing platform-wide.
  // When false: writes accept the request but discard the data; reads return null.
  // Historical rows are preserved.
  const LOCATION_SHARING_ENABLED = false;

  app.post("/api/public/update-carrier-location", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    if (!LOCATION_SHARING_ENABLED) {
      return res.json({ ok: true, sharing_disabled: true });
    }
    try {
      const { orderNumber, carrierName, lat, lng, timestamp } = req.body;
      if (!orderNumber || lat == null || lng == null) {
        return res.status(400).json({ error: "orderNumber, lat, lng required" });
      }
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      try {
        await p.query(
          `INSERT INTO carrier_locations (order_number, carrier_name, lat, lng, timestamp)
           VALUES ($1, $2, $3, $4, $5)`,
          [orderNumber, carrierName || "Unknown", lat, lng, timestamp || Date.now()]
        );
      } finally { await p.end(); }
      res.json({ ok: true });
    } catch (error: any) {
      console.error("Update carrier location error:", error);
      res.status(500).json({ error: "Failed to update location" });
    }
  });

  app.options("/api/public/update-carrier-location", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  app.get("/api/dealer/orders/:orderNumber/carrier-location", async (req, res) => {
    const session = req.session as any;
    if (!session?.dealerUserId) return res.status(401).json({ error: "Not authenticated" });
    if (!LOCATION_SHARING_ENABLED) {
      return res.json({ location: null, sharing_disabled: true });
    }
    try {
      const { orderNumber } = req.params;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderCheck = await p.query(
        `SELECT id FROM orders WHERE order_number = $1 AND dealer_id = $2`,
        [orderNumber, session.dealerUserId]
      );
      if (orderCheck.rows.length === 0) {
        p.end();
        return res.status(404).json({ error: "Order not found" });
      }
      const result = await p.query(
        `SELECT carrier_name, lat, lng, timestamp, created_at
         FROM carrier_locations
         WHERE order_number = $1
         ORDER BY timestamp DESC
         LIMIT 1`,
        [orderNumber]
      );
      p.end();
      if (result.rows.length === 0) {
        return res.json({ location: null });
      }
      const row = result.rows[0];
      res.json({
        location: {
          carrierName: row.carrier_name,
          lat: parseFloat(row.lat),
          lng: parseFloat(row.lng),
          timestamp: parseInt(row.timestamp),
          updatedAt: row.created_at,
        }
      });
    } catch (error: any) {
      console.error("Get carrier location error:", error);
      res.status(500).json({ error: "Failed to get location" });
    }
  });

  // ===== Inspection Photo Upload =====
  app.post("/api/public/sync-inspection-photos", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    try {
      const { orderNumber, type, photos, carrierName } = req.body;
      if (!orderNumber || !type || !photos || !Array.isArray(photos)) {
        return res.status(400).json({ error: "orderNumber, type, and photos[] required" });
      }
      const fs = await import("fs");
      const path = await import("path");
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const dir = path.default.join(process.cwd(), "uploads", "inspection-photos", orderNumber);
      if (!fs.default.existsSync(dir)) {
        fs.default.mkdirSync(dir, { recursive: true });
      }
      let saved = 0;
      for (const photo of photos) {
        const base64Data = (photo.photoData || photo.photo || "").replace(/^data:image\/\w+;base64,/, "");
        if (!base64Data || base64Data.length < 100) continue;
        const fileName = photo.fileName || `${type}-${Date.now()}-${saved}.jpg`;
        const filePath = path.default.join(dir, fileName);
        fs.default.writeFileSync(filePath, Buffer.from(base64Data, "base64"));
        const dbPath = `uploads/inspection-photos/${orderNumber}/${fileName}`;
        await p.query(
          `INSERT INTO inspection_photos (order_number, photo_type, file_path, notes, carrier_name)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`,
          [orderNumber, type, dbPath, photo.notes || "", carrierName || ""]
        );
        saved++;
      }
      p.end();
      console.log(`Synced ${saved} ${type} photos for order ${orderNumber} from Freight Connect`);
      res.json({ ok: true, saved });
    } catch (error: any) {
      console.error("Sync inspection photos error:", error);
      res.status(500).json({ error: "Failed to sync photos" });
    }
  });

  app.options("/api/public/sync-inspection-photos", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  app.options("/api/public/upload-inspection-photo", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  app.post("/api/public/upload-inspection-photo", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    try {
      const { orderNumber, type, photo, notes, carrierName } = req.body;
      if (!orderNumber || !type || !photo) {
        return res.status(400).json({ error: "orderNumber, type (pickup/delivery), and photo (base64) required" });
      }
      if (!["pickup", "delivery"].includes(type)) {
        return res.status(400).json({ error: "type must be 'pickup' or 'delivery'" });
      }
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const fs = await import("fs");
      const path = await import("path");
      const dir = path.default.join(process.cwd(), "uploads", "inspection-photos", orderNumber);
      fs.default.mkdirSync(dir, { recursive: true });

      const base64Data = photo.replace(/^data:image\/\w+;base64,/, "");
      const fileName = `${type}-${Date.now()}.jpg`;
      const filePath = path.default.join(dir, fileName);
      fs.default.writeFileSync(filePath, Buffer.from(base64Data, "base64"));

      const dbPath = `uploads/inspection-photos/${orderNumber}/${fileName}`;
      await p.query(
        `INSERT INTO inspection_photos (order_number, photo_type, file_path, notes, carrier_name)
         VALUES ($1, $2, $3, $4, $5)`,
        [orderNumber, type, dbPath, notes || null, carrierName || "Unknown"]
      );
      p.end();
      console.log(`Inspection photo uploaded for order ${orderNumber} (${type}) by ${carrierName || "unknown"}`);
      res.json({ ok: true, filePath: dbPath });
    } catch (error: any) {
      console.error("Upload inspection photo error:", error);
      res.status(500).json({ error: "Failed to upload photo" });
    }
  });

  app.get("/api/dealer/orders/:orderNumber/inspection-photos", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { orderNumber } = req.params;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderCheck = await p.query(
        "SELECT id FROM orders WHERE order_number = $1 AND dealer_id = $2",
        [orderNumber, dealerId]
      );
      if (orderCheck.rows.length === 0) {
        p.end();
        return res.status(404).json({ error: "Order not found" });
      }
      const photos = await p.query(
        `SELECT id, photo_type, file_path, notes, carrier_name, created_at
         FROM inspection_photos WHERE order_number = $1 ORDER BY created_at ASC`,
        [orderNumber]
      );
      p.end();
      res.json({ photos: photos.rows });
    } catch (error: any) {
      console.error("Get inspection photos error:", error);
      res.status(500).json({ error: "Failed to get photos" });
    }
  });

  app.get("/api/uploads/inspection-photos/:orderNumber/:fileName", async (req, res) => {
    try {
      const fs = await import("fs");
      const pathMod = await import("path");
      const filePath = pathMod.default.join(process.cwd(), "uploads", "inspection-photos", req.params.orderNumber, req.params.fileName);
      if (!fs.default.existsSync(filePath)) {
        return res.status(404).json({ error: "Photo not found" });
      }
      res.setHeader("Content-Type", "image/jpeg");
      res.sendFile(filePath);
    } catch {
      res.status(500).json({ error: "Failed to serve photo" });
    }
  });

  // ===== Public Photo API (used by Freight Connect and Haul.VIN) =====
  app.get("/api/public/order-photos/:orderNumber", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    try {
      const { orderNumber } = req.params;
      const type = req.query.type as string;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const orderRes = await p.query(
        `SELECT o.id, o.order_number, o.year, o.make, o.model, o.vin, o.vehicle_type,
                o.pickup_city, o.pickup_address, o.dropoff_city, o.dropoff_address,
                o.status, o.picked_up_at, o.delivered_at,
                d.company_name as dealer_company
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id
         WHERE o.order_number = $1`,
        [orderNumber]
      );
      const order = orderRes.rows[0] || null;
      let carrier: any = null;

      if (order) {
        const carrierRes = await p.query(
          `SELECT c.company_name as carrier_company, c.contact_name as carrier_contact
           FROM carrier_bids cb
           LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
           WHERE cb.order_id::text = $1
           AND cb.status = 'accepted' LIMIT 1`,
          [order.id.toString()]
        );
        carrier = carrierRes.rows[0] || null;
      }

      let query = `SELECT id, photo_type, file_path, notes, carrier_name, created_at
                    FROM inspection_photos WHERE order_number = $1`;
      const params: any[] = [orderNumber];
      if (type && ["pickup", "delivery"].includes(type)) {
        query += ` AND photo_type = $2`;
        params.push(type);
      }
      query += ` ORDER BY created_at ASC`;
      const localPhotos = await p.query(query, params);
      p.end();

      let allPhotos = localPhotos.rows.map((p: any) => ({
        id: p.id,
        photo_type: p.photo_type,
        file_path: p.file_path,
        url: `/api/${p.file_path}`,
        notes: p.notes,
        carrier_name: p.carrier_name,
        created_at: p.created_at,
        source: "local",
      }));

      let fcOrderData: any = null;
      const FREIGHT_CONNECT_URL = "https://freight-connect--aunsayyed.replit.app";
      try {
        const fcUrl = `${FREIGHT_CONNECT_URL}/api/public/order-photos/${orderNumber}${type ? `?type=${type}` : ""}`;
        const fcRes = await fetch(fcUrl, { signal: AbortSignal.timeout(5000) });
        if (fcRes.ok) {
          const fcData = await fcRes.json();
          fcOrderData = fcData;
          const fcPhotos = fcData.photos || [];
          if (Array.isArray(fcPhotos) && fcPhotos.length > 0) {
            const fcMapped = fcPhotos.map((p: any, idx: number) => {
              let photoUrl = "";
              if (p.photoData) {
                photoUrl = p.photoData.startsWith("data:") 
                  ? p.photoData 
                  : `data:image/jpeg;base64,${p.photoData}`;
              } else if (p.url) {
                photoUrl = p.url.startsWith("http") ? p.url : `${FREIGHT_CONNECT_URL}${p.url}`;
              }
              return {
                id: p.id || `fc-${idx}`,
                photo_type: p.photoType || p.photo_type || type || "pickup",
                file_path: p.fileName || "",
                url: photoUrl,
                notes: p.notes || "",
                carrier_name: p.carrierName || fcData.carrierName || carrier?.carrier_company || "",
                created_at: p.createdAt || p.created_at || new Date().toISOString(),
                source: "freight-connect",
              };
            });
            const localIds = new Set(allPhotos.map((p: any) => p.file_path));
            const newFcPhotos = fcMapped.filter((p: any) => !localIds.has(p.file_path));
            allPhotos = [...allPhotos, ...newFcPhotos];
          }
          if (!carrier && fcData.carrierName) {
            carrier = { carrier_company: fcData.carrierName };
          }
        }
      } catch (fcErr: any) {
        console.log("Freight Connect photo fetch skipped:", fcErr.message);
      }

      if (!order && !fcOrderData) {
        return res.status(404).json({ error: "Order not found" });
      }

      const src = order || fcOrderData || {};
      res.json({
        orderNumber: order?.order_number || fcOrderData?.orderNumber || orderNumber,
        vehicleInfo: order ? `${order.year || ""} ${order.make || ""} ${order.model || ""}`.trim() : (fcOrderData?.vehicleInfo || ""),
        vin: order?.vin || fcOrderData?.vin || "",
        vehicleType: order?.vehicle_type || fcOrderData?.vehicleType || "",
        pickupCity: order?.pickup_city || fcOrderData?.pickupCity || "",
        pickupAddress: order?.pickup_address || fcOrderData?.pickupAddress || "",
        dropoffCity: order?.dropoff_city || fcOrderData?.dropoffCity || "",
        dropoffAddress: order?.dropoff_address || fcOrderData?.dropoffAddress || "",
        status: order?.status || fcOrderData?.status || "",
        dealerName: order?.dealer_company || fcOrderData?.dealerName || "",
        carrierName: carrier?.carrier_company || carrier?.carrier_contact || fcOrderData?.carrierName || "",
        pickedUpAt: order?.picked_up_at || fcOrderData?.pickedUpAt || null,
        deliveredAt: order?.delivered_at || fcOrderData?.deliveredAt || null,
        photos: allPhotos,
      });
    } catch (error: any) {
      console.error("Get public order photos error:", error);
      res.status(500).json({ error: "Failed to get photos" });
    }
  });

  app.options("/api/public/order-photos/:orderNumber", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.sendStatus(204);
  });

  // ===== BOL PDF Generation =====
  app.get("/api/dealer/orders/:orderNumber/bol/:type", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { orderNumber, type } = req.params;
      if (!["pickup", "delivery"].includes(type)) {
        return res.status(400).json({ error: "Type must be 'pickup' or 'delivery'" });
      }

      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });

      const orderRes = await p.query(
        `SELECT o.*, d.company_name as dealer_company, d.contact_person as dealer_contact,
                d.email as dealer_email, d.phone as dealer_phone, d.address as dealer_address,
                d.city as dealer_city, d.province as dealer_province, d.postal_code as dealer_postal
         FROM orders o
         LEFT JOIN dealers d ON d.id::text = o.dealer_id
         WHERE o.order_number = $1 AND o.dealer_id = $2`,
        [orderNumber, dealerId]
      );
      if (orderRes.rows.length === 0) { p.end(); return res.status(404).json({ error: "Order not found" }); }
      const order = orderRes.rows[0];

      const bidRes = await p.query(
        `SELECT cb.*, c.company_name as carrier_company, c.contact_name as carrier_contact,
                c.contact_email as carrier_email, c.contact_phone as carrier_phone,
                c.mc_number as carrier_mc
         FROM carrier_bids cb
         LEFT JOIN carriers c ON c.id::text = cb.carrier_id::text
         WHERE cb.order_id::text = $1 AND cb.status = 'accepted' LIMIT 1`,
        [order.id]
      );
      const carrier = bidRes.rows[0] || null;

      const photosRes = await p.query(
        `SELECT file_path, notes, carrier_name, created_at
         FROM inspection_photos WHERE order_number = $1 AND photo_type = $2
         ORDER BY created_at ASC`,
        [orderNumber, type]
      );
      const photos = photosRes.rows;
      p.end();

      const PDFDocument = (await import("pdfkit")).default;
      const fs = await import("fs");
      const pathMod = await import("path");

      const doc = new PDFDocument({ size: "LETTER", margin: 50 });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="HaulVIN-BOL-${type}-${orderNumber}.pdf"`);
      doc.pipe(res);

      const logoPath = pathMod.default.join(process.cwd(), "client", "public", "haulvin-logo.png");
      if (fs.default.existsSync(logoPath)) {
        doc.image(logoPath, 50, 40, { width: 140 });
      } else {
        doc.fontSize(24).font("Helvetica-Bold").fillColor("#0891b2").text("Haul.VIN", 50, 50);
      }
      doc.fontSize(9).font("Helvetica").fillColor("#64748b").text("Vehicle Transport Platform", 50, 88);
      doc.text("www.haul.vin", 50, 100);

      const bolTitle = type === "pickup" ? "PICKUP BILL OF LADING" : "DELIVERY BILL OF LADING";
      doc.fontSize(18).font("Helvetica-Bold").fillColor("#0f172a").text(bolTitle, 300, 50, { align: "right" });
      doc.fontSize(10).font("Helvetica").fillColor("#475569");
      doc.text(`BOL #: HV-${type.toUpperCase()}-${orderNumber}`, 300, 78, { align: "right" });
      doc.text(`Date: ${new Date().toLocaleDateString("en-CA")}`, 300, 92, { align: "right" });
      doc.text(`Order #: ${orderNumber}`, 300, 106, { align: "right" });

      doc.moveTo(50, 130).lineTo(562, 130).strokeColor("#e2e8f0").lineWidth(1).stroke();

      let y = 150;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("VEHICLE INFORMATION", 50, y);
      y += 20;
      doc.fontSize(10).font("Helvetica").fillColor("#0f172a");
      doc.text(`Vehicle: ${order.year || ""} ${order.make || ""} ${order.model || ""}`.trim(), 50, y); y += 16;
      if (order.vin) { doc.text(`VIN: ${order.vin}`, 50, y); y += 16; }
      if (order.vehicle_type) { doc.text(`Type: ${order.vehicle_type}`, 50, y); y += 16; }
      const operable = order.vehicle_operable !== false ? "Yes" : "No";
      doc.text(`Operable: ${operable}`, 50, y); y += 16;
      if (order.vehicle_notes) { doc.text(`Notes: ${order.vehicle_notes}`, 50, y); y += 16; }

      y += 10;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(0.5).stroke();
      y += 15;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("SHIPPER / DEALER", 50, y);
      if (carrier) {
        doc.text("CARRIER", 320, y);
      }
      y += 20;
      doc.fontSize(10).font("Helvetica").fillColor("#0f172a");
      doc.text(order.dealer_company || order.name || "—", 50, y);
      if (carrier) { doc.text(carrier.carrier_company || carrier.carrier_name || "—", 320, y); }
      y += 14;
      doc.fillColor("#475569");
      if (order.dealer_contact) { doc.text(order.dealer_contact, 50, y); }
      if (carrier?.carrier_contact) { doc.text(carrier.carrier_contact, 320, y); }
      y += 14;
      if (order.dealer_phone) { doc.text(`Ph: ${order.dealer_phone}`, 50, y); }
      if (carrier?.carrier_phone) { doc.text(`Ph: ${carrier.carrier_phone}`, 320, y); }
      y += 14;
      if (order.dealer_email) { doc.text(order.dealer_email, 50, y); }
      if (carrier?.carrier_email) { doc.text(carrier.carrier_email, 320, y); }
      y += 14;
      if (carrier?.carrier_mc) { doc.text(`MC#: ${carrier.carrier_mc}`, 320, y); y += 14; }

      y += 10;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(0.5).stroke();
      y += 15;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("PICKUP", 50, y);
      doc.text("DROP-OFF", 320, y);
      y += 20;
      doc.fontSize(10).font("Helvetica").fillColor("#0f172a");
      doc.text(order.pickup_address || order.pickup_city || "—", 50, y, { width: 240 });
      doc.text(order.dropoff_address || order.dropoff_city || "—", 320, y, { width: 240 });
      y += 28;
      doc.fillColor("#475569");
      if (order.pickup_contact) { doc.text(`Contact: ${order.pickup_contact}`, 50, y); }
      if (order.dropoff_contact) { doc.text(`Contact: ${order.dropoff_contact}`, 320, y); }
      y += 14;
      if (order.pickup_contact_phone) { doc.text(`Ph: ${order.pickup_contact_phone}`, 50, y); }
      if (order.dropoff_contact_phone) { doc.text(`Ph: ${order.dropoff_contact_phone}`, 320, y); }
      y += 14;
      if (order.pickup_date) { doc.text(`Date: ${order.pickup_date}`, 50, y); }
      if (order.dropoff_date) { doc.text(`Date: ${order.dropoff_date}`, 320, y); }

      y += 25;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(0.5).stroke();
      y += 15;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2")
        .text(type === "pickup" ? "PICKUP CONDITION" : "DELIVERY CONDITION", 50, y);
      y += 20;

      if (photos.length > 0) {
        doc.fontSize(9).font("Helvetica").fillColor("#475569")
          .text(`${photos.length} inspection photo(s) attached`, 50, y);
        y += 16;

        for (const photo of photos) {
          if (y > 620) {
            doc.addPage();
            y = 50;
          }
          const fullPath = pathMod.default.join(process.cwd(), photo.file_path);
          if (fs.default.existsSync(fullPath)) {
            try {
              doc.image(fullPath, 50, y, { width: 240, height: 180 });
              y += 185;
            } catch {
              doc.fontSize(8).fillColor("#94a3b8").text("[Photo could not be rendered]", 50, y);
              y += 14;
            }
          }
          if (photo.notes) {
            doc.fontSize(8).font("Helvetica").fillColor("#475569").text(photo.notes, 50, y, { width: 460 });
            y += 14;
          }
          const photoDate = new Date(photo.created_at).toLocaleString("en-CA");
          doc.fontSize(7).fillColor("#94a3b8").text(`Uploaded: ${photoDate} by ${photo.carrier_name || "Carrier"}`, 50, y);
          y += 20;
        }
      } else {
        doc.fontSize(10).font("Helvetica").fillColor("#94a3b8")
          .text("No inspection photos uploaded yet.", 50, y);
        y += 20;
      }

      if (y > 620) { doc.addPage(); y = 50; }
      y += 10;
      doc.moveTo(50, y).lineTo(562, y).strokeColor("#e2e8f0").lineWidth(0.5).stroke();
      y += 20;

      doc.fontSize(11).font("Helvetica-Bold").fillColor("#0891b2").text("SIGNATURES", 50, y);
      y += 25;
      doc.fontSize(9).font("Helvetica").fillColor("#475569");
      doc.text("Shipper Signature: ____________________________", 50, y);
      doc.text("Date: ______________", 380, y);
      y += 30;
      doc.text("Carrier Signature: ____________________________", 50, y);
      doc.text("Date: ______________", 380, y);
      y += 30;
      doc.text("Receiver Signature: ____________________________", 50, y);
      doc.text("Date: ______________", 380, y);

      y += 40;
      doc.fontSize(7).font("Helvetica").fillColor("#94a3b8")
        .text("This Bill of Lading is generated by Haul.VIN — Canada's vehicle transport platform. All terms subject to the transport agreement.", 50, y, { width: 500, align: "center" });

      doc.end();
    } catch (error: any) {
      console.error("BOL PDF generation error:", error);
      res.status(500).json({ error: "Failed to generate BOL" });
    }
  });

  // ============================================
  // CRM SYNC & DEALER ACTIVITY ADMIN ENDPOINTS
  // ============================================

  app.get("/api/admin/dealer/:dealerId/activity-timeline", async (req, res) => {
    try {
      const { dealerId } = req.params;
      const limit = parseInt(req.query.limit as string) || 100;
      const events = await storage.getDealerActivityEvents(dealerId, limit);
      res.json(events);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/dealer/:dealerId/login-history", async (req, res) => {
    try {
      const { dealerId } = req.params;
      const limit = parseInt(req.query.limit as string) || 100;
      const sessions = await storage.getDealerLoginSessions(dealerId, limit);
      res.json(sessions);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/dealer/:dealerId/crm-sync-logs", async (req, res) => {
    try {
      const { dealerId } = req.params;
      const limit = parseInt(req.query.limit as string) || 100;
      const logs = await storage.getCrmSyncLogs(dealerId, limit);
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/crm/sync-status", async (req, res) => {
    try {
      const stats = await storage.getCrmSyncStats();
      const failedEvents = await storage.getDealerActivityEventsByStatus("failed", 20);
      const pendingEvents = await storage.getDealerActivityEventsByStatus("pending", 20);
      res.json({ stats, failedEvents, pendingEvents });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/crm/sync-logs", async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 100;
      const logs = await storage.getCrmSyncLogs(undefined, limit);
      res.json(logs);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/crm/retry-failed", async (req, res) => {
    try {
      const { crmRetry } = await import("./crmRetry");
      const result = await crmRetry.retryFailedSyncs();
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/admin/crm/retry-event/:eventId", async (req, res) => {
    try {
      const { crmRetry } = await import("./crmRetry");
      const success = await crmRetry.retrySpecificEvent(req.params.eventId);
      res.json({ success });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/crm/hubspot-status", async (req, res) => {
    try {
      const { getCrmProvider } = await import("./crmService");
      const provider = getCrmProvider();
      const configured = !!process.env.HUBSPOT_API_KEY;
      res.json({
        provider: provider.name,
        configured,
        hubspotKeySet: configured,
        trackedEvents: [
          "dealer_status_changed (prospect/lead/onboarded/active)",
          "login_success / login_failed",
          "quote_requested (via order creation)",
          "quote_accepted (dealer approves quote)",
          "order_created",
          "order_delivered",
          "payment_succeeded",
          "marketprice_search",
          "call_logged / email_logged / text_logged",
        ],
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/admin/dealer/:dealerId/profile", async (req, res) => {
    try {
      const dealer = await storage.getDealer(req.params.dealerId);
      if (!dealer) return res.status(404).json({ error: "Dealer not found" });
      const stats = await storage.getDealerActivityEvents(dealer.id, 1);
      const loginSessions = await storage.getDealerLoginSessions(dealer.id, 5);
      const syncLogs = await storage.getCrmSyncLogs(dealer.id, 5);
      res.json({
        dealer,
        recentActivity: stats,
        recentLogins: loginSessions,
        recentSyncLogs: syncLogs,
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // ============ SUPPORT TICKETS API (Dealer → Staff communication) ============

  app.get("/api/dealer/support-tickets", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT st.*, 
                (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id) as message_count,
                (SELECT sm2.message FROM support_messages sm2 WHERE sm2.ticket_id = st.id ORDER BY sm2.created_at DESC LIMIT 1) as last_message,
                (SELECT sm3.sender_type FROM support_messages sm3 WHERE sm3.ticket_id = st.id ORDER BY sm3.created_at DESC LIMIT 1) as last_sender,
                (SELECT sm4.created_at FROM support_messages sm4 WHERE sm4.ticket_id = st.id ORDER BY sm4.created_at DESC LIMIT 1) as last_message_at
         FROM support_tickets st WHERE st.dealer_id = $1 ORDER BY st.updated_at DESC`,
        [dealerId]
      );
      p.end();
      res.json(result.rows);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load tickets" });
    }
  });

  app.post("/api/dealer/support-tickets", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { orderId, orderNumber, subject, message } = req.body;
      if (!subject || !message) return res.status(400).json({ error: "Subject and message required" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const dealerInfo = await p.query("SELECT company_name FROM dealers WHERE id::text = $1", [dealerId]);
      const dealerName = dealerInfo.rows[0]?.company_name || "Dealer";
      const ticket = await p.query(
        `INSERT INTO support_tickets (dealer_id, order_id, order_number, subject) VALUES ($1, $2, $3, $4) RETURNING *`,
        [dealerId, orderId || null, orderNumber || null, subject]
      );
      await p.query(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_name, message) VALUES ($1, 'dealer', $2, $3)`,
        [ticket.rows[0].id, dealerName, message]
      );
      p.end();
      res.json(ticket.rows[0]);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to create ticket" });
    }
  });

  app.get("/api/dealer/support-tickets/:ticketId/messages", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const check = await p.query("SELECT id FROM support_tickets WHERE id::text = $1 AND dealer_id = $2", [req.params.ticketId, dealerId]);
      if (check.rows.length === 0) { p.end(); return res.status(404).json({ error: "Ticket not found" }); }
      const result = await p.query(
        "SELECT * FROM support_messages WHERE ticket_id::text = $1 ORDER BY created_at ASC",
        [req.params.ticketId]
      );
      p.end();
      res.json(result.rows);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load messages" });
    }
  });

  app.post("/api/dealer/support-tickets/:ticketId/messages", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: "Message required" });
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const check = await p.query("SELECT id FROM support_tickets WHERE id::text = $1 AND dealer_id = $2", [req.params.ticketId, dealerId]);
      if (check.rows.length === 0) { p.end(); return res.status(404).json({ error: "Ticket not found" }); }
      const dealerInfo = await p.query("SELECT company_name FROM dealers WHERE id::text = $1", [dealerId]);
      const dealerName = dealerInfo.rows[0]?.company_name || "Dealer";
      const result = await p.query(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_name, message) VALUES ($1::uuid, 'dealer', $2, $3) RETURNING *`,
        [req.params.ticketId, dealerName, message]
      );
      await p.query("UPDATE support_tickets SET updated_at = NOW() WHERE id::text = $1", [req.params.ticketId]);
      p.end();
      res.json(result.rows[0]);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to send message" });
    }
  });

  // Staff-side support ticket endpoints
  app.get("/api/support-tickets", async (req, res) => {
    const userId = (req.session as any)?.staffUserId;
    if (!userId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT st.*,
                d.company_name as dealer_name, d.contact_email as dealer_email,
                (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id) as message_count,
                (SELECT sm2.message FROM support_messages sm2 WHERE sm2.ticket_id = st.id ORDER BY sm2.created_at DESC LIMIT 1) as last_message,
                (SELECT sm3.sender_type FROM support_messages sm3 WHERE sm3.ticket_id = st.id ORDER BY sm3.created_at DESC LIMIT 1) as last_sender,
                (SELECT sm4.created_at FROM support_messages sm4 WHERE sm4.ticket_id = st.id ORDER BY sm4.created_at DESC LIMIT 1) as last_message_at
         FROM support_tickets st
         LEFT JOIN dealers d ON d.id::text = st.dealer_id
         ORDER BY CASE WHEN st.status = 'open' THEN 0 WHEN st.status = 'in_progress' THEN 1 ELSE 2 END, st.updated_at DESC`
      );
      p.end();
      res.json(result.rows);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load tickets" });
    }
  });

  app.get("/api/support-tickets/:ticketId/messages", async (req, res) => {
    const userId = (req.session as any)?.staffUserId;
    if (!userId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        "SELECT * FROM support_messages WHERE ticket_id::text = $1 ORDER BY created_at ASC",
        [req.params.ticketId]
      );
      p.end();
      res.json(result.rows);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load messages" });
    }
  });

  app.post("/api/support-tickets/:ticketId/messages", async (req, res) => {
    const userId = (req.session as any)?.staffUserId;
    if (!userId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { message } = req.body;
      if (!message) return res.status(400).json({ error: "Message required" });
      const user = await storage.getStaffUser(userId);
      const senderName = user?.name || "Support";
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `INSERT INTO support_messages (ticket_id, sender_type, sender_name, message) VALUES ($1::uuid, 'staff', $2, $3) RETURNING *`,
        [req.params.ticketId, senderName, message]
      );
      await p.query("UPDATE support_tickets SET updated_at = NOW(), status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END WHERE id::text = $1", [req.params.ticketId]);
      p.end();
      res.json(result.rows[0]);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to send message" });
    }
  });

  app.patch("/api/support-tickets/:ticketId", async (req, res) => {
    const userId = (req.session as any)?.staffUserId;
    if (!userId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { status, priority, assignedTo } = req.body;
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const sets: string[] = ["updated_at = NOW()"];
      const vals: any[] = [];
      let idx = 1;
      if (status) { sets.push(`status = $${idx}`); vals.push(status); idx++; }
      if (priority) { sets.push(`priority = $${idx}`); vals.push(priority); idx++; }
      if (assignedTo !== undefined) { sets.push(`assigned_to = $${idx}`); vals.push(assignedTo); idx++; }
      vals.push(req.params.ticketId);
      const result = await p.query(`UPDATE support_tickets SET ${sets.join(", ")} WHERE id::text = $${idx} RETURNING *`, vals);
      p.end();
      res.json(result.rows[0]);
    } catch (error: any) {
      res.status(500).json({ error: "Failed to update ticket" });
    }
  });

  // ============ JOB BOARD SECTIONS API (New/Aging/Expired) ============

  app.get("/api/dealer/order-metrics", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT
           COUNT(*) FILTER (WHERE o.status IN ('quoted','pending_price','placed') AND o.created_at > NOW() - INTERVAL '48 hours') as new_count,
           COUNT(*) FILTER (WHERE o.status IN ('quoted','pending_price','placed') AND o.created_at <= NOW() - INTERVAL '48 hours' AND o.created_at > NOW() - INTERVAL '14 days') as aging_count,
           COUNT(*) FILTER (WHERE o.status IN ('quoted','pending_price','placed') AND o.created_at <= NOW() - INTERVAL '14 days') as expired_count,
           COUNT(*) FILTER (WHERE o.status = 'dispatched' OR o.status = 'picked_up') as in_transit_count,
           AVG(EXTRACT(EPOCH FROM (
             COALESCE(
               (SELECT MIN(cb.created_at) FROM carrier_bids cb WHERE cb.order_id::text = o.id AND cb.status = 'accepted'),
               NOW()
             ) - o.created_at
           )) / 3600) FILTER (WHERE EXISTS (SELECT 1 FROM carrier_bids cb WHERE cb.order_id::text = o.id AND cb.status = 'accepted')) as avg_match_hours
         FROM orders o WHERE o.dealer_id = $1`,
        [dealerId]
      );
      p.end();
      const row = result.rows[0] || {};
      res.json({
        newCount: parseInt(row.new_count) || 0,
        agingCount: parseInt(row.aging_count) || 0,
        expiredCount: parseInt(row.expired_count) || 0,
        inTransitCount: parseInt(row.in_transit_count) || 0,
        avgMatchHours: row.avg_match_hours ? Math.round(parseFloat(row.avg_match_hours)) : null,
      });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load metrics" });
    }
  });

  app.post("/api/dealer/orders/:id/relaunch", async (req, res) => {
    const dealerId = (req.session as any)?.dealerUserId;
    if (!dealerId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const check = await p.query("SELECT id, dealer_id FROM orders WHERE id::text = $1", [req.params.id]);
      if (check.rows.length === 0 || check.rows[0].dealer_id !== dealerId) { p.end(); return res.status(404).json({ error: "Order not found" }); }
      await p.query("UPDATE orders SET created_at = NOW(), status = 'placed' WHERE id::text = $1", [req.params.id]);
      p.end();
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to relaunch order" });
    }
  });

  // Carrier job board sections (New/Aging/Expired)
  app.get("/api/carrier/jobboard-sections", async (req, res) => {
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT o.id, o.order_number, o.pickup_city, o.dropoff_city, o.vehicle_type, o.year, o.make, o.model,
                o.total, o.status, o.created_at,
                (SELECT COUNT(*) FROM carrier_bids cb WHERE cb.order_id::text = o.id) as bid_count,
                CASE 
                  WHEN o.created_at > NOW() - INTERVAL '48 hours' THEN 'new'
                  WHEN o.created_at > NOW() - INTERVAL '14 days' THEN 'aging'
                  ELSE 'expired'
                END as section
         FROM orders o
         WHERE o.dealer_id IS NOT NULL AND o.status IN ('quoted', 'pending_price', 'placed')
         ORDER BY o.created_at DESC`
      );
      p.end();
      const jobs = result.rows.map((r: any) => ({
        id: r.id,
        orderNumber: r.order_number,
        route: `${r.pickup_city || 'TBD'} → ${r.dropoff_city || 'TBD'}`,
        pickupCity: r.pickup_city,
        dropoffCity: r.dropoff_city,
        vehicleType: r.vehicle_type,
        year: r.year,
        make: r.make,
        model: r.model,
        bidCount: parseInt(r.bid_count) || 0,
        createdAt: r.created_at,
        section: r.section,
      }));
      res.json({
        new: jobs.filter(j => j.section === "new"),
        aging: jobs.filter(j => j.section === "aging"),
        expired: jobs.filter(j => j.section === "expired"),
      });
    } catch (error: any) {
      res.status(500).json({ error: "Failed to load job board sections" });
    }
  });

  // ===== CARRIER COMPLIANCE & ONBOARDING ROUTES =====
  app.get("/api/carrier-compliance", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const result = await compliancePool.query("SELECT * FROM carrier_compliance ORDER BY created_at DESC");
      res.json(result.rows);
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  const complianceCreateSchema = z.object({
    businessName: z.string().min(1, "Business name is required"),
    carrierId: z.string().optional(),
    businessType: z.string().optional(),
    contactName: z.string().optional(),
    contactEmail: z.string().email().optional().or(z.literal("")),
    contactPhone: z.string().optional(),
  });

  app.post("/api/carrier-compliance", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    const parsed = complianceCreateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten().fieldErrors });
    try {
      const b = req.body;
      const result = await compliancePool.query(
        `INSERT INTO carrier_compliance (
          carrier_id, business_name, business_type, contact_name, contact_email, contact_phone,
          address, city, province, postal_code, country, years_in_business, fleet_size,
          equipment_types, open_units, enclosed_units, flatbed_units, lowboy_units, driveaway_units, tow_truck_units,
          nsc_number, nsc_province, cvor_number, cvor_province, dot_number, mc_number, fmcsa_registered,
          insurance_provider, insurance_policy, insurance_expiry, insurance_coverage, insurance_broker, insurance_broker_phone,
          overall_status, notes, nitro_id, updated_at
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,LPAD((FLOOR(RANDOM() * 900000000) + 100000000)::BIGINT::TEXT, 9, '0'),NOW())
        RETURNING *`,
        [
          b.carrierId || null, b.businessName || "", b.businessType || null, b.contactName || null, b.contactEmail || null, b.contactPhone || null,
          b.address || null, b.city || null, b.province || null, b.postalCode || null, b.country || "Canada", b.yearsInBusiness || null, b.fleetSize || null,
          b.equipmentTypes || [], b.openUnits || 0, b.enclosedUnits || 0, b.flatbedUnits || 0, b.lowboyUnits || 0, b.driveawayUnits || 0, b.towTruckUnits || 0,
          b.nscNumber || null, b.nscProvince || null, b.cvorNumber || null, b.cvorProvince || null, b.dotNumber || null, b.mcNumber || null, b.fmcsaRegistered || false,
          b.insuranceProvider || null, b.insurancePolicy || null, b.insuranceExpiry || null, b.insuranceCoverage || null, b.insuranceBroker || null, b.insuranceBrokerPhone || null,
          b.overallStatus || "Pending", b.notes || null,
        ]
      );
      res.json(result.rows[0]);
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.get("/api/carrier-compliance/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const result = await compliancePool.query("SELECT * FROM carrier_compliance WHERE id = $1", [req.params.id]);
      if (result.rows.length === 0) return res.status(404).json({ error: "Not found" });
      res.json(result.rows[0]);
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.patch("/api/carrier-compliance/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const b = req.body;
      const fields: string[] = [];
      const values: unknown[] = [];
      let idx = 1;
      const fieldMap: Record<string, string> = {
        carrierId: "carrier_id", businessName: "business_name", businessType: "business_type",
        contactName: "contact_name", contactEmail: "contact_email", contactPhone: "contact_phone",
        address: "address", city: "city", province: "province", postalCode: "postal_code", country: "country",
        yearsInBusiness: "years_in_business", fleetSize: "fleet_size", equipmentTypes: "equipment_types",
        openUnits: "open_units", enclosedUnits: "enclosed_units", flatbedUnits: "flatbed_units",
        lowboyUnits: "lowboy_units", driveawayUnits: "driveaway_units", towTruckUnits: "tow_truck_units",
        nscNumber: "nsc_number", nscProvince: "nsc_province", cvorNumber: "cvor_number", cvorProvince: "cvor_province",
        dotNumber: "dot_number", mcNumber: "mc_number", fmcsaRegistered: "fmcsa_registered",
        insuranceProvider: "insurance_provider", insurancePolicy: "insurance_policy", insuranceExpiry: "insurance_expiry",
        insuranceCoverage: "insurance_coverage", insuranceBroker: "insurance_broker", insuranceBrokerPhone: "insurance_broker_phone",
        onboardingStatus: "onboarding_status", plaidVerified: "plaid_verified", contractSigned: "contract_signed",
        overallStatus: "overall_status", notes: "notes",
      };
      for (const [jsKey, pgCol] of Object.entries(fieldMap)) {
        if (b[jsKey] !== undefined) {
          fields.push(`${pgCol} = $${idx++}`);
          values.push(b[jsKey]);
        }
      }
      if (fields.length === 0) {
        const r = await compliancePool.query("SELECT * FROM carrier_compliance WHERE id = $1", [req.params.id]);
        return res.json(r.rows[0]);
      }
      fields.push(`updated_at = NOW()`);
      values.push(req.params.id);
      const result = await compliancePool.query(
        `UPDATE carrier_compliance SET ${fields.join(", ")} WHERE id = $${idx} RETURNING *`,
        values
      );
      if (result.rows.length === 0) return res.status(404).json({ error: "Not found" });
      res.json(result.rows[0]);
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.delete("/api/carrier-compliance/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      await compliancePool.query("DELETE FROM carrier_documents WHERE carrier_compliance_id = $1", [req.params.id]);
      await compliancePool.query("DELETE FROM carrier_compliance WHERE id = $1", [req.params.id]);
      res.json({ ok: true });
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.post("/api/carrier-compliance/:id/generate-link", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const crypto = await import("crypto");
      const complianceRes = await compliancePool.query("SELECT id, onboarding_token FROM carrier_compliance WHERE id = $1", [req.params.id]);
      if (complianceRes.rows.length === 0) return res.status(404).json({ error: "Not found" });
      const record = complianceRes.rows[0];
      const token = record.onboarding_token || crypto.default.randomBytes(32).toString("hex");
      if (!record.onboarding_token) {
        await compliancePool.query(
          "UPDATE carrier_compliance SET onboarding_token = $1, onboarding_status = 'pending', updated_at = NOW() WHERE id = $2",
          [token, req.params.id]
        );
      }
      const onboardingUrl = `https://haul.vin/carrier-onboarding/${token}`;
      res.json({ token, onboardingUrl });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post("/api/carrier-compliance/:id/send-onboarding", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const crypto = await import("crypto");
      const complianceRes = await compliancePool.query("SELECT * FROM carrier_compliance WHERE id = $1", [req.params.id]);
      if (complianceRes.rows.length === 0) return res.status(404).json({ error: "Not found" });
      const record = complianceRes.rows[0];
      const token = record.onboarding_token || crypto.default.randomBytes(32).toString("hex");
      await compliancePool.query(
        "UPDATE carrier_compliance SET onboarding_token = $1, onboarding_status = $2, updated_at = NOW() WHERE id = $3",
        [token, "pending", req.params.id]
      );

      const toEmail = req.body.email || record.contact_email;
      if (!toEmail) return res.status(400).json({ error: "No email address on file" });

      const onboardingUrl = `https://haul.vin/carrier-onboarding/${token}`;

      try {
        const { client } = await getUncachableResendClient();
        await client.emails.send({
          from: "Nitro Technologies <support@nitrotechnologies.io>",
          reply_to: "support@nitrotechnologies.io",
          to: toEmail,
          subject: `Nitro Technologies — Complete Your Carrier Onboarding`,
          html: `
            <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">
              <h2 style="color:#1a1a1a;">Carrier Onboarding — Nitro Technologies</h2>
              <p>Hello ${record.contact_name || record.business_name || "there"},</p>
              <p>You have been invited to complete your carrier compliance onboarding with Nitro Technologies Inc.</p>
              <p>Please click the button below to complete your onboarding form. This link is unique to your account.</p>
              <div style="text-align:center;margin:32px 0;">
                <a href="${onboardingUrl}" style="background:#2563eb;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:600;font-size:16px;">
                  Complete Onboarding
                </a>
              </div>
              <p style="font-size:12px;color:#666;">Or copy this link: ${onboardingUrl}</p>
              <p style="font-size:12px;color:#888;margin-top:32px;">Nitro Technologies Inc. &mdash; Canada's Auto Transport Network</p>
            </div>
          `,
        });
      } catch (emailErr: any) {
        console.error("Failed to send onboarding email:", emailErr.message);
        return res.status(500).json({ error: "Failed to send email: " + emailErr.message });
      }

      res.json({ ok: true, token, onboardingUrl });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  app.get("/dealer/carrier-onboarding/complete", (_req, res) => {
    res.redirect(301, "/carrier-onboarding/complete");
  });

  app.get("/dealer/carrier-onboarding/:token", (req, res) => {
    res.redirect(301, `/carrier-onboarding/${req.params.token}`);
  });

  app.get("/api/carrier-onboarding/:token", async (req, res) => {
    try {
      const result = await compliancePool.query(
        "SELECT id, business_name, business_type, contact_name, contact_email, contact_phone, address, city, province, postal_code, country, years_in_business, fleet_size, equipment_types, open_units, enclosed_units, flatbed_units, lowboy_units, driveaway_units, tow_truck_units, nsc_number, nsc_province, cvor_number, cvor_province, dot_number, mc_number, fmcsa_registered, onboarding_status, plaid_verified, overall_status FROM carrier_compliance WHERE onboarding_token = $1",
        [req.params.token]
      );
      if (result.rows.length === 0) return res.status(404).json({ error: "Invalid or expired onboarding link" });
      const record = result.rows[0];
      if (!record.onboarding_status || record.onboarding_status === "pending") {
        await compliancePool.query(
          "UPDATE carrier_compliance SET onboarding_status = 'in_progress', updated_at = NOW() WHERE onboarding_token = $1 AND (onboarding_status IS NULL OR onboarding_status = 'pending')",
          [req.params.token]
        );
        record.onboarding_status = "in_progress";
      }
      res.json(record);
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  const onboardingSubmitSchema = z.object({
    businessName: z.string().optional(),
    businessType: z.string().optional(),
    contactName: z.string().optional(),
    contactEmail: z.string().email().optional().or(z.literal("")),
    contactPhone: z.string().optional(),
    address: z.string().optional(),
    city: z.string().optional(),
    province: z.string().optional(),
    postalCode: z.string().optional(),
    country: z.string().optional(),
    yearsInBusiness: z.string().optional(),
    fleetSize: z.number().nullable().optional(),
    equipmentTypes: z.array(z.string()).optional(),
    openUnits: z.number().optional(), enclosedUnits: z.number().optional(),
    flatbedUnits: z.number().optional(), lowboyUnits: z.number().optional(),
    driveawayUnits: z.number().optional(), towTruckUnits: z.number().optional(),
    nscNumber: z.string().optional(), nscProvince: z.string().optional(),
    cvorNumber: z.string().optional(), cvorProvince: z.string().optional(),
    dotNumber: z.string().optional(), mcNumber: z.string().optional(),
    fmcsaRegistered: z.boolean().optional(),
    plaidVerified: z.boolean().optional(),
  });

  app.post("/api/carrier-onboarding/:token/submit", async (req, res) => {
    const parsedBody = onboardingSubmitSchema.safeParse(req.body);
    if (!parsedBody.success) return res.status(400).json({ error: parsedBody.error.flatten().fieldErrors });
    try {
      const existing = await compliancePool.query("SELECT id FROM carrier_compliance WHERE onboarding_token = $1", [req.params.token]);
      if (existing.rows.length === 0) return res.status(404).json({ error: "Invalid link" });
      const id = existing.rows[0].id;
      const b = req.body;
      await compliancePool.query(
        `UPDATE carrier_compliance SET
          business_name = COALESCE($1, business_name),
          business_type = COALESCE($2, business_type),
          contact_name = COALESCE($3, contact_name),
          contact_email = COALESCE($4, contact_email),
          contact_phone = COALESCE($5, contact_phone),
          address = COALESCE($6, address),
          city = COALESCE($7, city),
          province = COALESCE($8, province),
          postal_code = COALESCE($9, postal_code),
          country = COALESCE($10, country),
          years_in_business = COALESCE($11, years_in_business),
          fleet_size = COALESCE($12, fleet_size),
          equipment_types = COALESCE($13, equipment_types),
          open_units = COALESCE($14, open_units),
          enclosed_units = COALESCE($15, enclosed_units),
          flatbed_units = COALESCE($16, flatbed_units),
          lowboy_units = COALESCE($17, lowboy_units),
          driveaway_units = COALESCE($18, driveaway_units),
          tow_truck_units = COALESCE($19, tow_truck_units),
          nsc_number = COALESCE($20, nsc_number),
          nsc_province = COALESCE($21, nsc_province),
          cvor_number = COALESCE($22, cvor_number),
          cvor_province = COALESCE($23, cvor_province),
          dot_number = COALESCE($24, dot_number),
          mc_number = COALESCE($25, mc_number),
          fmcsa_registered = COALESCE($26, fmcsa_registered),
          plaid_verified = COALESCE($27, plaid_verified),
          contract_signed = false,
          onboarding_status = 'complete',
          overall_status = 'In Progress',
          updated_at = NOW()
        WHERE id = $28`,
        [
          b.businessName || null, b.businessType || null, b.contactName || null, b.contactEmail || null, b.contactPhone || null,
          b.address || null, b.city || null, b.province || null, b.postalCode || null, b.country || null,
          b.yearsInBusiness || null, b.fleetSize || null, b.equipmentTypes || null,
          b.openUnits !== undefined ? b.openUnits : null, b.enclosedUnits !== undefined ? b.enclosedUnits : null,
          b.flatbedUnits !== undefined ? b.flatbedUnits : null, b.lowboyUnits !== undefined ? b.lowboyUnits : null,
          b.driveawayUnits !== undefined ? b.driveawayUnits : null, b.towTruckUnits !== undefined ? b.towTruckUnits : null,
          b.nscNumber || null, b.nscProvince || null, b.cvorNumber || null, b.cvorProvince || null,
          b.dotNumber || null, b.mcNumber || null, b.fmcsaRegistered !== undefined ? b.fmcsaRegistered : null,
          b.plaidVerified || false, id,
        ]
      );
      res.json({ ok: true });
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.get("/api/carrier-documents/:complianceId", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const result = await compliancePool.query(
        "SELECT * FROM carrier_documents WHERE carrier_compliance_id = $1 ORDER BY uploaded_at DESC",
        [req.params.complianceId]
      );
      res.json(result.rows);
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.post("/api/carrier-documents/:complianceId", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const maxSize = 20 * 1024 * 1024;
      const chunks: Buffer[] = [];
      let totalSize = 0;
      req.on("data", (chunk) => {
        totalSize += chunk.length;
        if (totalSize > maxSize) {
          res.status(413).json({ error: "File too large (max 20MB)" });
          req.destroy();
        }
        chunks.push(chunk);
      });
      req.on("end", async () => {
        if (res.headersSent) return;
        const buffer = Buffer.concat(chunks);
        const rawName = String(req.headers["x-filename"] || "document").replace(/[^a-zA-Z0-9._-]/g, "_");
        const title = String(req.headers["x-title"] || rawName);
        const ext = rawName.split(".").pop()?.toLowerCase() || "";
        const allowedExts = ["pdf", "jpg", "jpeg", "png", "doc", "docx"];
        if (!allowedExts.includes(ext)) {
          return res.status(400).json({ error: "Only PDF, JPG, PNG, DOC, DOCX files allowed" });
        }
        const fileName = `${Date.now()}-${rawName}`;
        const fs = await import("fs");
        const pathMod = await import("path");
        const uploadDir = pathMod.join(process.cwd(), "uploads", "carrier-docs");
        if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });
        const filePath = pathMod.join(uploadDir, fileName);
        fs.writeFileSync(filePath, buffer);
        const fileUrl = `/uploads/carrier-docs/${fileName}`;
        let result;
        try {
          result = await compliancePool.query(
            "INSERT INTO carrier_documents (carrier_compliance_id, title, file_url) VALUES ($1, $2, $3) RETURNING *",
            [req.params.complianceId, title, fileUrl]
          );
        } catch (dbErr: unknown) {
          fs.unlink(filePath, () => {});
          return res.status(500).json({ error: dbErr instanceof Error ? dbErr.message : "DB insert failed" });
        }
        res.json(result.rows[0]);
      });
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.delete("/api/carrier-documents/:docId", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const fs = await import("fs");
      const path = await import("path");
      const existing = await compliancePool.query("SELECT file_url FROM carrier_documents WHERE id = $1", [req.params.docId]);
      if (existing.rows.length > 0) {
        const fileUrl: string = existing.rows[0].file_url;
        const fileName = fileUrl.split("/").pop();
        if (fileName) {
          const filePath = path.join(process.cwd(), "uploads", "carrier-docs", fileName);
          fs.unlink(filePath, () => {});
        }
      }
      await compliancePool.query("DELETE FROM carrier_documents WHERE id = $1", [req.params.docId]);
      res.json({ ok: true });
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.post("/api/carrier-compliance/:id/nitroconnect", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) return res.status(400).json({ error: "Email and password required" });
    if (password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
    try {
      const compliance = await compliancePool.query("SELECT * FROM carrier_compliance WHERE id = $1", [req.params.id]);
      if (compliance.rows.length === 0) return res.status(404).json({ error: "Compliance record not found" });
      const rec = compliance.rows[0];
      const bcrypt = await import("bcryptjs");
      const hashed = await bcrypt.default.hash(password, 10);
      const emailLower = email.toLowerCase().trim();
      if (rec.carrier_id) {
        await compliancePool.query(
          "UPDATE carriers SET on_nitro_connect = true, contact_email = $1, carrier_password = $2, active = true WHERE id = $3",
          [emailLower, hashed, rec.carrier_id]
        );
      } else {
        const existing = await compliancePool.query("SELECT id FROM carriers WHERE contact_email = $1", [emailLower]);
        let carrierId: string;
        if (existing.rows.length > 0) {
          carrierId = existing.rows[0].id;
          await compliancePool.query(
            "UPDATE carriers SET on_nitro_connect = true, carrier_password = $1, active = true WHERE id = $2",
            [hashed, carrierId]
          );
        } else {
          const newCarrier = await compliancePool.query(
            "INSERT INTO carriers (company_name, contact_name, contact_email, on_nitro_connect, carrier_password, active) VALUES ($1, $2, $3, true, $4, true) RETURNING id",
            [rec.business_name || "Unknown Carrier", rec.contact_name || null, emailLower, hashed]
          );
          carrierId = newCarrier.rows[0].id;
        }
        await compliancePool.query("UPDATE carrier_compliance SET carrier_id = $1 WHERE id = $2", [carrierId, req.params.id]);
      }
      await compliancePool.query(
        "UPDATE carrier_compliance SET nitroconnect_email = $1, nitroconnect_granted = true, updated_at = NOW() WHERE id = $2",
        [emailLower, req.params.id]
      );
      res.json({ ok: true, email: emailLower });
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  app.delete("/api/carrier-compliance/:id/nitroconnect", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Not authenticated" });
    try {
      const compliance = await compliancePool.query("SELECT carrier_id FROM carrier_compliance WHERE id = $1", [req.params.id]);
      if (compliance.rows.length === 0) return res.status(404).json({ error: "Not found" });
      const { carrier_id } = compliance.rows[0];
      if (carrier_id) {
        await compliancePool.query("UPDATE carriers SET on_nitro_connect = false, carrier_password = NULL WHERE id = $1", [carrier_id]);
      }
      await compliancePool.query("UPDATE carrier_compliance SET nitroconnect_granted = false, nitroconnect_email = NULL, updated_at = NOW() WHERE id = $1", [req.params.id]);
      res.json({ ok: true });
    } catch (e: unknown) {
      res.status(500).json({ error: e instanceof Error ? e.message : "Unknown error" });
    }
  });

  // Creates a Plaid hosted Identity Verification session (ID doc + selfie)
  // Returns a shareable_url the carrier opens to complete verification on Plaid's hosted page
  app.post("/api/plaid/create-idv-session", async (req, res) => {
    const { onboardingToken } = req.body as { onboardingToken?: string };
    if (!onboardingToken) return res.status(400).json({ error: "onboardingToken required" });
    if (!process.env.PLAID_IDV_TEMPLATE_ID) return res.status(500).json({ error: "IDV template not configured" });
    try {
      const record = await compliancePool.query(
        "SELECT id, contact_name, contact_email, contact_phone FROM carrier_compliance WHERE onboarding_token = $1",
        [onboardingToken]
      );
      if (record.rows.length === 0) return res.status(404).json({ error: "Invalid token" });
      const row = record.rows[0];
      const clientUserId = row.id.toString();

      // Build name parts from contact_name
      const nameParts = (row.contact_name || "").trim().split(/\s+/);
      const givenName = nameParts[0] || "";
      const familyName = nameParts.slice(1).join(" ") || nameParts[0] || "";

      // Normalize phone to E.164 — Plaid requires this format
      const rawPhone = (row.contact_phone || "").replace(/\D/g, "");
      const e164Phone = rawPhone.startsWith("1") && rawPhone.length === 11
        ? `+${rawPhone}`
        : rawPhone.length === 10
          ? `+1${rawPhone}`
          : rawPhone.length > 0 && row.contact_phone?.startsWith("+")
            ? row.contact_phone
            : null;

      const idvResponse = await (plaidClient as any).identityVerificationCreate({
        template_id: process.env.PLAID_IDV_TEMPLATE_ID,
        gave_consent: true,
        is_shareable: true,
        user: {
          client_user_id: clientUserId,
          ...(row.contact_email ? { email_address: row.contact_email } : {}),
          ...(e164Phone ? { phone_number: e164Phone } : {}),
          ...(givenName ? { name: { given_name: givenName, family_name: familyName } } : {}),
        },
      });

      const sessionId: string = idvResponse.data.id;
      const shareableUrl: string = idvResponse.data.shareable_url;

      // Persist session ID so we can check status later
      await compliancePool.query(
        "UPDATE carrier_compliance SET plaid_idv_session_id = $1, updated_at = NOW() WHERE id = $2",
        [sessionId, row.id]
      );

      res.json({ session_id: sessionId, session_url: shareableUrl });
    } catch (e: unknown) {
      const errBody = (e as any)?.response?.data;
      const msg = errBody
        ? `Plaid error: ${errBody.error_code || ""} ${errBody.error_message || ""}`.trim()
        : e instanceof Error ? e.message : "Unknown error";
      console.error("[IDV] create-session error:", msg, errBody || e);
      res.status(500).json({ error: msg });
    }
  });

  // Checks the status of the hosted Plaid IDV session and marks verified if successful
  app.post("/api/plaid/check-idv-status", async (req, res) => {
    const { onboardingToken } = req.body as { onboardingToken?: string };
    if (!onboardingToken) return res.status(400).json({ error: "onboardingToken required" });
    try {
      const record = await compliancePool.query(
        "SELECT id, contact_name, plaid_idv_session_id FROM carrier_compliance WHERE onboarding_token = $1",
        [onboardingToken]
      );
      if (record.rows.length === 0) return res.status(404).json({ error: "Invalid token" });
      const row = record.rows[0];
      const sessionId: string | null = row.plaid_idv_session_id;
      if (!sessionId) return res.status(400).json({ error: "No verification session found. Please start verification first." });

      const applicationName: string = (row.contact_name || "").trim().toLowerCase();

      const idvResult = await (plaidClient as any).identityVerificationGet({
        identity_verification_id: sessionId,
      });

      const status: string = idvResult.data.status;
      if (status !== "success") {
        return res.status(400).json({
          error: status === "failed"
            ? "Verification was unsuccessful. Please try again."
            : "Verification is still in progress. Please complete the steps on the Plaid page and try again.",
          status,
        });
      }

      // Extract name from the verified ID document
      let idName: string | null = null;
      const docData = idvResult.data.documentary_verification;
      const extracted = docData?.documents?.[0]?.extracted_data;
      if (extracted) {
        idName = [extracted.first_name, extracted.last_name].filter(Boolean).join(" ") || null;
      }
      if (!idName && idvResult.data.user?.name) {
        const n = idvResult.data.user.name;
        idName = [n.given_name, n.family_name].filter(Boolean).join(" ") || null;
      }

      const nameMatched: boolean | null = (idName && applicationName)
        ? idName.trim().toLowerCase() === applicationName
        : null;

      await compliancePool.query(
        "UPDATE carrier_compliance SET plaid_verified = true, updated_at = NOW() WHERE id = $1",
        [row.id]
      );
      res.json({ ok: true, idName, applicationName: row.contact_name, nameMatched, status });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Unknown error";
      res.status(500).json({ error: msg });
    }
  });

  // =================== CRM ===================

  const crmPool = async () => {
    const { Pool } = await import("pg");
    return new Pool({ connectionString: process.env.DATABASE_URL });
  };

  // Current CRM user
  app.get("/api/crm/me", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const user = await storage.getStaffUser((req.session as any).staffUserId);
    if (!user) return res.status(404).json({ error: "Not found" });
    res.json({ id: user.id, name: user.name, email: user.email, role: user.role });
  });

  // All staff users (for owner assignment)
  app.get("/api/crm/staff", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const users = await storage.getAllStaffUsers();
    res.json(users.filter((u: any) => u.active).map((u: any) => ({ id: u.id, name: u.name, email: u.email })));
  });

  // List contacts
  app.get("/api/crm/contacts", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { type = "dealer", search = "", status = "", province = "", city = "", owned_by = "" } = req.query as Record<string, string>;
    const p = await crmPool();
    try {
      let q = `SELECT * FROM crm_contacts WHERE type = $1`;
      const params: any[] = [type];
      if (search) { q += ` AND (company_name ILIKE $${params.length + 1} OR contact_name ILIKE $${params.length + 1} OR email ILIKE $${params.length + 1})`; params.push(`%${search}%`); }
      if (status) { q += ` AND status = $${params.length + 1}`; params.push(status); }
      if (province) { q += ` AND province ILIKE $${params.length + 1}`; params.push(`%${province}%`); }
      if (city) { q += ` AND city ILIKE $${params.length + 1}`; params.push(`%${city}%`); }
      if (owned_by) { q += ` AND owned_by = $${params.length + 1}`; params.push(owned_by); }
      q += ` ORDER BY created_at DESC`;
      const result = await p.query(q, params);
      res.json(result.rows);
    } finally { p.end(); }
  });

  // Create contact
  app.post("/api/crm/contacts", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { type, company_name, website, contact_name, email, phone, financial_contact, financial_contact_email, status = "New Prospect", address, city, province, notes, owned_by } = req.body;
    if (!company_name) return res.status(400).json({ error: "company_name is required" });
    const p = await crmPool();
    try {
      const r = await p.query(
        `INSERT INTO crm_contacts (type, company_name, website, contact_name, email, phone, financial_contact, financial_contact_email, status, address, city, province, notes, owned_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [type || "dealer", company_name, website, contact_name, email, phone, financial_contact, financial_contact_email, status, address, city, province, notes, owned_by]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  // Update contact
  app.put("/api/crm/contacts/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { company_name, website, contact_name, email, phone, financial_contact, financial_contact_email, status, address, city, province, notes, owned_by } = req.body;
    const p = await crmPool();
    try {
      const r = await p.query(
        `UPDATE crm_contacts SET company_name=$1, website=$2, contact_name=$3, email=$4, phone=$5, financial_contact=$6, financial_contact_email=$7, status=$8, address=$9, city=$10, province=$11, notes=$12, owned_by=$13, updated_at=NOW()
         WHERE id=$14 RETURNING *`,
        [company_name, website, contact_name, email, phone, financial_contact, financial_contact_email, status, address, city, province, notes, owned_by, req.params.id]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  // Delete contact
  app.delete("/api/crm/contacts/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const p = await crmPool();
    try {
      await p.query(`DELETE FROM crm_contacts WHERE id=$1`, [req.params.id]);
      res.json({ ok: true });
    } finally { p.end(); }
  });

  // Update contact status
  app.patch("/api/crm/contacts/:id/status", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { status } = req.body;
    const p = await crmPool();
    try {
      const r = await p.query(`UPDATE crm_contacts SET status=$1, updated_at=NOW() WHERE id=$2 RETURNING *`, [status, req.params.id]);
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  // Get activities for a contact
  app.get("/api/crm/contacts/:id/activities", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const p = await crmPool();
    try {
      const r = await p.query(`SELECT * FROM crm_activities WHERE contact_id=$1 ORDER BY created_at DESC`, [req.params.id]);
      res.json(r.rows);
    } finally { p.end(); }
  });

  // Log activity (call or note)
  app.post("/api/crm/activities", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { contact_id, type, subject, body, direction, duration_minutes, call_source, staff_name } = req.body;
    const p = await crmPool();
    try {
      const r = await p.query(
        `INSERT INTO crm_activities (contact_id, type, subject, body, direction, duration_minutes, call_source, staff_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [contact_id, type || "note", subject, body, direction || "outbound", duration_minutes, call_source || "manual", staff_name]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  // Send email via ZeptoMail (stub — plug in API key when ready)
  app.post("/api/crm/emails/send", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { contact_id, to_email, to_name, from_name, subject, body, staff_name } = req.body;
    if (!to_email || !subject || !body) return res.status(400).json({ error: "to_email, subject, body required" });
    const ZEPTO_API_KEY = process.env.ZEPTO_MAIL_API_KEY || "";
    const p = await crmPool();
    try {
      let zeptoMessageId: string | null = null;
      let emailStatus = "sent";
      if (ZEPTO_API_KEY) {
        try {
          const zeptoRes = await fetch("https://api.zeptomail.ca/v1.1/email", {
            method: "POST",
            headers: { "Authorization": ZEPTO_API_KEY.startsWith("Zoho-enczapikey ") ? ZEPTO_API_KEY : `Zoho-enczapikey ${ZEPTO_API_KEY}`, "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({
              from: { address: "dealers@nitrotechnologies.io", name: from_name || "Nitro Technologies" },
              to: [{ email_address: { address: to_email, name: to_name || to_email } }],
              subject,
              htmlbody: body,
            }),
          });
          const zdata = await zeptoRes.json() as any;
          zeptoMessageId = zdata?.data?.[0]?.message_id || null;
          emailStatus = zeptoRes.ok ? "sent" : "failed";
        } catch { emailStatus = "failed"; }
      } else {
        emailStatus = "sent_stub";
      }
      const r = await p.query(
        `INSERT INTO crm_activities (contact_id, type, subject, body, direction, email_status, zepto_message_id, staff_name)
         VALUES ($1,'email',$2,$3,'outbound',$4,$5,$6) RETURNING *`,
        [contact_id, subject, body, emailStatus, zeptoMessageId, staff_name]
      );
      res.json({ ok: true, activity: r.rows[0], emailStatus });
    } finally { p.end(); }
  });

  // ZeptoMail webhook — update email status on delivery events
  app.post("/api/crm/webhook/zepto", async (req, res) => {
    const events = Array.isArray(req.body) ? req.body : [req.body];
    const p = await crmPool();
    try {
      for (const event of events) {
        const msgId = event.message_id || event.messageId;
        const evType = (event.event || event.type || "").toLowerCase();
        let status = null;
        if (evType.includes("sent") || evType.includes("delivered")) status = "delivered";
        else if (evType.includes("open")) status = "opened";
        else if (evType.includes("click")) status = "clicked";
        else if (evType.includes("bounce")) status = "bounced";
        if (msgId && status) {
          await p.query(`UPDATE crm_activities SET email_status=$1 WHERE zepto_message_id=$2`, [status, msgId]);
        }
      }
      res.json({ ok: true });
    } finally { p.end(); }
  });

  // CRM reporting
  app.get("/api/crm/reports", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { contact_type = "", from_date = "", to_date = "", province = "", city = "" } = req.query as Record<string, string>;
    const p = await crmPool();
    try {
      let dateFilter = "";
      const params: any[] = [];
      if (from_date) { params.push(from_date); dateFilter += ` AND a.created_at >= $${params.length}`; }
      if (to_date) { params.push(to_date); dateFilter += ` AND a.created_at <= $${params.length}`; }
      let ctFilter = "";
      if (contact_type) { params.push(contact_type); ctFilter += ` AND c.type = $${params.length}`; }
      let provFilter = "";
      if (province) { params.push(`%${province}%`); provFilter += ` AND c.province ILIKE $${params.length}`; }
      if (city) { params.push(`%${city}%`); provFilter += ` AND c.city ILIKE $${params.length}`; }

      const statsQ = `
        SELECT
          COUNT(*) FILTER (WHERE a.type = 'email') as total_emails,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status IN ('sent','sent_stub','delivered')) as emails_sent,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'delivered') as emails_delivered,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'opened') as emails_opened,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'bounced') as emails_bounced,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'clicked') as emails_clicked,
          COUNT(*) FILTER (WHERE a.type = 'call') as total_calls
        FROM crm_activities a
        JOIN crm_contacts c ON c.id = a.contact_id
        WHERE 1=1 ${dateFilter}${ctFilter}${provFilter}
      `;
      const stats = await p.query(statsQ, params);

      const unopenedQ = `
        SELECT c.id, c.company_name, c.contact_name, c.email, c.city, c.province, c.type,
               MAX(a.created_at) as last_email_at
        FROM crm_contacts c
        JOIN crm_activities a ON a.contact_id = c.id
        WHERE a.type = 'email' ${dateFilter}${ctFilter}${provFilter}
        AND NOT EXISTS (
          SELECT 1 FROM crm_activities a2
          WHERE a2.contact_id = c.id AND a2.type = 'email' AND a2.email_status = 'opened'
        )
        GROUP BY c.id, c.company_name, c.contact_name, c.email, c.city, c.province, c.type
        ORDER BY last_email_at DESC
      `;
      const unopened = await p.query(unopenedQ, params);

      // Per-user stats
      const userStatsQ = `
        SELECT
          COALESCE(a.staff_name, '(Unassigned)') as staff_name,
          COUNT(*) FILTER (WHERE a.type = 'email') as emails_sent,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'delivered') as emails_delivered,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'opened') as emails_opened,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'bounced') as emails_bounced,
          COUNT(*) FILTER (WHERE a.type = 'email' AND a.email_status = 'clicked') as emails_clicked,
          COUNT(*) FILTER (WHERE a.type = 'call') as calls_logged
        FROM crm_activities a
        JOIN crm_contacts c ON c.id = a.contact_id
        WHERE 1=1 ${dateFilter}${ctFilter}${provFilter}
        GROUP BY a.staff_name
        ORDER BY emails_sent DESC NULLS LAST
      `;
      const userStats = await p.query(userStatsQ, params);

      // Contacts owned per user
      const contactOwnerParams: any[] = [];
      let ownerCtFilter = "";
      if (contact_type) { contactOwnerParams.push(contact_type); ownerCtFilter += ` AND type = $${contactOwnerParams.length}`; }
      let ownerProvFilter = "";
      if (province) { contactOwnerParams.push(`%${province}%`); ownerProvFilter += ` AND province ILIKE $${contactOwnerParams.length}`; }
      if (city) { contactOwnerParams.push(`%${city}%`); ownerProvFilter += ` AND city ILIKE $${contactOwnerParams.length}`; }
      const ownedQ = `
        SELECT COALESCE(owned_by, '(Unassigned)') as owned_by, COUNT(*) as contacts_owned
        FROM crm_contacts WHERE 1=1 ${ownerCtFilter}${ownerProvFilter}
        GROUP BY owned_by ORDER BY contacts_owned DESC
      `;
      const owned = await p.query(ownedQ, contactOwnerParams);

      res.json({ stats: stats.rows[0], unopened: unopened.rows, userStats: userStats.rows, ownedStats: owned.rows });
    } finally { p.end(); }
  });

  // ─── CRM Email Templates ──────────────────────────────────────────────────────

  app.get("/api/crm/templates", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const p = await crmPool();
    try {
      const r = await p.query(`SELECT * FROM crm_email_templates ORDER BY name ASC`);
      res.json(r.rows);
    } finally { p.end(); }
  });

  app.post("/api/crm/templates", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { name, subject, body } = req.body;
    if (!name) return res.status(400).json({ error: "name required" });
    const p = await crmPool();
    try {
      const r = await p.query(
        `INSERT INTO crm_email_templates (name, subject, body) VALUES ($1,$2,$3) RETURNING *`,
        [name, subject || "", body || ""]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  app.put("/api/crm/templates/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { name, subject, body } = req.body;
    const p = await crmPool();
    try {
      const r = await p.query(
        `UPDATE crm_email_templates SET name=$1, subject=$2, body=$3, updated_at=NOW() WHERE id=$4 RETURNING *`,
        [name, subject || "", body || "", req.params.id]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  app.delete("/api/crm/templates/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const p = await crmPool();
    try {
      await p.query(`DELETE FROM crm_email_templates WHERE id=$1`, [req.params.id]);
      res.json({ ok: true });
    } finally { p.end(); }
  });

  // ─── CRM Email Signatures ─────────────────────────────────────────────────────

  app.get("/api/crm/signatures", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const p = await crmPool();
    try {
      const r = await p.query(`SELECT * FROM crm_email_signatures ORDER BY is_default DESC, name ASC`);
      res.json(r.rows);
    } finally { p.end(); }
  });

  app.post("/api/crm/signatures", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { name, html_content, is_default } = req.body;
    if (!name) return res.status(400).json({ error: "name required" });
    const p = await crmPool();
    try {
      if (is_default) await p.query(`UPDATE crm_email_signatures SET is_default=FALSE`);
      const r = await p.query(
        `INSERT INTO crm_email_signatures (name, html_content, is_default) VALUES ($1,$2,$3) RETURNING *`,
        [name, html_content || "", !!is_default]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  app.put("/api/crm/signatures/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const { name, html_content, is_default } = req.body;
    const p = await crmPool();
    try {
      if (is_default) await p.query(`UPDATE crm_email_signatures SET is_default=FALSE`);
      const r = await p.query(
        `UPDATE crm_email_signatures SET name=$1, html_content=$2, is_default=$3, updated_at=NOW() WHERE id=$4 RETURNING *`,
        [name, html_content || "", !!is_default, req.params.id]
      );
      res.json(r.rows[0]);
    } finally { p.end(); }
  });

  app.delete("/api/crm/signatures/:id", async (req, res) => {
    if (!(req.session as any)?.staffUserId) return res.status(401).json({ error: "Unauthorized" });
    const p = await crmPool();
    try {
      await p.query(`DELETE FROM crm_email_signatures WHERE id=$1`, [req.params.id]);
      res.json({ ok: true });
    } finally { p.end(); }
  });

  // =================== NitroConnect Public API ===================
  // These endpoints are called by NitroConnect (the carrier portal) to sync fee data
  // and look up carrier records by nitro_id or email.

  app.options("/api/nitroconnect/*", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.sendStatus(204);
  });

  // GET /api/nitroconnect/carrier-fees?bidAmount=X
  // Returns the booking fee and net payable for a given bid amount.
  // NitroConnect calls this to show the carrier their fee BEFORE they submit a bid.
  app.get("/api/nitroconnect/carrier-fees", (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    const bidAmount = parseFloat(String(req.query.bidAmount || "0"));
    if (isNaN(bidAmount) || bidAmount <= 0) {
      return res.status(400).json({ error: "bidAmount query param required (e.g. ?bidAmount=1000)" });
    }
    const bookingFee = bidAmount <= 500 ? 30 : bidAmount <= 1000 ? 60 : bidAmount <= 1500 ? 85 : 100;
    const netPayable = Math.max(0, bidAmount - bookingFee);
    res.json({
      bidAmount,
      bookingFee,
      netPayable,
      feeTiers: [
        { range: "≤ $500",        fee: 30  },
        { range: "$501 – $1,000", fee: 60  },
        { range: "$1,001 – $1,500", fee: 85 },
        { range: "$1,501+",       fee: 100 },
      ],
    });
  });

  // GET /api/nitroconnect/carrier/:nitroId
  // Looks up a carrier's QuotePro record by their 9-digit Nitro ID.
  // NitroConnect uses this to link a logged-in carrier to their compliance record.
  app.get("/api/nitroconnect/carrier/:nitroId", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT cc.id as compliance_id, cc.nitro_id, cc.business_name, cc.contact_email,
                cc.contact_phone, cc.carrier_id, cc.onboarding_status, cc.nitroconnect_granted,
                c.id as carrier_id_main, c.company_name, c.on_nitro_connect
         FROM carrier_compliance cc
         LEFT JOIN carriers c ON c.id::text = cc.carrier_id::text
         WHERE cc.nitro_id = $1`,
        [req.params.nitroId]
      );
      p.end();
      if (result.rows.length === 0) return res.status(404).json({ error: "Carrier not found" });
      const r = result.rows[0];
      res.json({
        nitroId: r.nitro_id,
        complianceId: r.compliance_id,
        carrierId: r.carrier_id_main || r.carrier_id,
        businessName: r.business_name || r.company_name,
        contactEmail: r.contact_email,
        contactPhone: r.contact_phone,
        onboardingStatus: r.onboarding_status,
        nitroConnectGranted: r.nitroconnect_granted,
        onNitroConnect: r.on_nitro_connect,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // GET /api/nitroconnect/lookup?email=carrier@example.com
  // Looks up a carrier by email — used during NitroConnect login to link their account
  // to their QuotePro/compliance record and retrieve their carrier_id for bid submissions.
  app.get("/api/nitroconnect/lookup", async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    const email = String(req.query.email || "").toLowerCase().trim();
    if (!email) return res.status(400).json({ error: "email query param required" });
    try {
      const { Pool } = await import("pg");
      const p = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await p.query(
        `SELECT cc.nitro_id, cc.carrier_id, cc.business_name, cc.contact_email,
                cc.onboarding_status, cc.nitroconnect_granted,
                c.id as carrier_id_main
         FROM carrier_compliance cc
         LEFT JOIN carriers c ON c.id::text = cc.carrier_id::text
         WHERE LOWER(cc.contact_email) = $1 OR LOWER(c.contact_email) = $1
         LIMIT 1`,
        [email]
      );
      p.end();
      if (result.rows.length === 0) return res.status(404).json({ error: "No carrier found with that email" });
      const r = result.rows[0];
      res.json({
        nitroId: r.nitro_id,
        carrierId: r.carrier_id_main || r.carrier_id,
        businessName: r.business_name,
        contactEmail: r.contact_email,
        onboardingStatus: r.onboarding_status,
        nitroConnectGranted: r.nitroconnect_granted,
      });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    }
  });

  // =================== HAUL.VIN BROKER CRM ===================

  const hvPool = () => new Pool({ connectionString: process.env.DATABASE_URL });

  const hvAuth = (req: any, res: any, next: any) => {
    if (!req.session.hvUserId) return res.status(401).json({ error: "Not authenticated" });
    next();
  };

  // ── Auth ──────────────────────────────────────────────────────────────────

  app.post("/api/hv/auth/register", async (req: any, res: any) => {
    try {
      const { companyName, dot, mc, ownerName, email, password } = req.body;
      if (!companyName || !email || !password || !ownerName) return res.status(400).json({ error: "Missing required fields" });
      const bcrypt = await import("bcryptjs");
      const p = hvPool();
      const existing = await p.query("SELECT id FROM hv_users WHERE email = $1", [email.toLowerCase()]);
      if (existing.rows.length > 0) { await p.end(); return res.status(400).json({ error: "Email already registered" }); }
      const company = await p.query(
        "INSERT INTO hv_companies (name, dot, mc) VALUES ($1,$2,$3) RETURNING *",
        [companyName, dot || null, mc || null]
      );
      const hash = await bcrypt.default.hash(password, 10);
      const user = await p.query(
        "INSERT INTO hv_users (company_id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,'super_admin') RETURNING id, company_id, email, name, role",
        [company.rows[0].id, email.toLowerCase(), hash, ownerName]
      );
      await p.end();
      req.session.hvUserId = user.rows[0].id;
      req.session.hvCompanyId = company.rows[0].id;
      req.session.hvUserRole = "super_admin";
      req.session.hvUserName = ownerName;
      req.session.hvUserEmail = email.toLowerCase();
      res.json({ user: user.rows[0], company: company.rows[0] });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hv/auth/login", async (req: any, res: any) => {
    try {
      const { email, password } = req.body;
      const bcrypt = await import("bcryptjs");
      const p = hvPool();
      const r = await p.query(
        "SELECT u.*, c.name as company_name FROM hv_users u JOIN hv_companies c ON c.id = u.company_id WHERE u.email = $1 AND u.active = true",
        [email.toLowerCase()]
      );
      await p.end();
      if (!r.rows.length) return res.status(401).json({ error: "Invalid credentials" });
      const user = r.rows[0];
      const ok = await bcrypt.default.compare(password, user.password_hash);
      if (!ok) return res.status(401).json({ error: "Invalid credentials" });
      req.session.hvUserId = user.id;
      req.session.hvCompanyId = user.company_id;
      req.session.hvUserRole = user.role;
      req.session.hvUserName = user.name;
      req.session.hvUserEmail = user.email;
      try {
        const p2 = hvPool();
        try { await p2.query("UPDATE hv_users SET last_login_at=NOW() WHERE id=$1", [user.id]); }
        finally { await p2.end(); }
      } catch {}
      res.json({ id: user.id, name: user.name, email: user.email, role: user.role, companyId: user.company_id, companyName: user.company_name });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hv/auth/logout", (req: any, res: any) => {
    req.session.hvUserId = undefined;
    req.session.hvCompanyId = undefined;
    req.session.hvUserRole = undefined;
    req.session.hvUserName = undefined;
    req.session.hvUserEmail = undefined;
    res.json({ ok: true });
  });

  app.get("/api/hv/auth/me", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const r = await p.query(
        "SELECT u.id, u.name, u.email, u.role, u.company_id, c.name as company_name, c.dot, c.mc FROM hv_users u JOIN hv_companies c ON c.id = u.company_id WHERE u.id = $1",
        [req.session.hvUserId]
      );
      await p.end();
      if (!r.rows.length) return res.status(401).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Notifications (computed feed) ─────────────────────────────────────────
  app.get("/api/hv/notifications", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const lastReadIso: string | null = req.session.hvNotifLastReadAt || null;
      const lastRead = lastReadIso ? new Date(lastReadIso) : new Date(0);

      const [newLeadsR, ordersByStatusR, leadsByStatusR, newOrdersR] = await Promise.all([
        p.query(
          `SELECT id, name, created_at FROM hv_leads
           WHERE company_id=$1 AND (assigned_to IS NULL OR assigned_to = '')
           ORDER BY created_at DESC LIMIT 20`,
          [cid]
        ),
        p.query(
          `SELECT status, COUNT(*)::int AS count FROM hv_orders
           WHERE company_id=$1 GROUP BY status`,
          [cid]
        ),
        p.query(
          `SELECT status, COUNT(*)::int AS count FROM hv_leads
           WHERE company_id=$1 GROUP BY status`,
          [cid]
        ),
        p.query(
          `SELECT id, customer_name, quote_id, created_at FROM hv_orders
           WHERE company_id=$1 AND viewed_at IS NULL AND source='booking_form'
           ORDER BY created_at DESC LIMIT 20`,
          [cid]
        ),
      ]);
      const unviewedOrdersCount = await p.query(
        "SELECT COUNT(*)::int AS c FROM hv_orders WHERE company_id=$1 AND viewed_at IS NULL AND source='booking_form'",
        [cid]
      );

      const items = [
        ...newOrdersR.rows.map((row: any) => ({
          id: `order-${row.id}`,
          title: `New booking from ${row.customer_name || "Customer"}`,
          body: `Order ${row.quote_id} created from signed booking form.`,
          href: `/broker/orders/${row.id}`,
          createdAt: row.created_at,
          read: row.created_at ? new Date(row.created_at) <= lastRead : true,
        })),
        ...newLeadsR.rows.map((row: any) => ({
          id: `lead-${row.id}`,
          title: `New unassigned lead: ${row.name || "Customer"}`,
          body: "Assign to a rep from the Leads page.",
          href: `/broker/leads/${row.id}`,
          createdAt: row.created_at,
          read: row.created_at ? new Date(row.created_at) <= lastRead : true,
        })),
      ];
      const unread = items.filter((i: any) => !i.read).length;

      const byPipeline: Record<string, number> = {};
      for (const r of ordersByStatusR.rows) byPipeline[`order:${r.status}`] = r.count;
      for (const r of leadsByStatusR.rows) byPipeline[`lead:${r.status}`] = r.count;
      byPipeline["nav:orders_unviewed"] = unviewedOrdersCount.rows[0]?.c || 0;

      res.json({ items, unread, byPipeline });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    } finally {
      await p.end();
    }
  });
  app.put("/api/hv/notifications/mark-all-read", hvAuth, async (req: any, res: any) => {
    req.session.hvNotifLastReadAt = new Date().toISOString();
    res.json({ ok: true });
  });

  // ── Ask VINny (workspace AI assistant) ──────────────────────────────────
  app.post("/api/hv/vinny/chat", hvAuth, async (req: any, res: any) => {
    try {
      const cid = req.session.hvCompanyId;
      const incoming: Array<{ role: string; content: string }> = Array.isArray(req.body?.messages) ? req.body.messages : [];
      if (incoming.length === 0) return res.status(400).json({ error: "messages array required" });

      const cleaned = incoming
        .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
        .slice(-12)
        .map((m) => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 4000) }));
      if (cleaned.length === 0 || cleaned[cleaned.length - 1].role !== "user") {
        return res.status(400).json({ error: "last message must be from user" });
      }

      const p = hvPool();
      let stats: Record<string, unknown>;
      try {
        const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0,0,0,0);
        const weekStart = new Date(); weekStart.setDate(weekStart.getDate() - 7); weekStart.setHours(0,0,0,0);

        // Canonical lead status semantics (match dashboard stats endpoint):
        //   open      → status IN ('new','contacted','quoted')
        //   won/booked→ status IN ('booked','dispatched','delivered')
        //   lost      → status IN ('lost','cancelled')
        const [leadsByStatusR, ordersByStatusR, monthCohortR, leadsThisWeekR, pipelineR, ordersThisMonthR] = await Promise.all([
          p.query(`SELECT status, COUNT(*)::int AS c FROM hv_leads WHERE company_id=$1 GROUP BY status`, [cid]),
          p.query(`SELECT status, COUNT(*)::int AS c FROM hv_orders WHERE company_id=$1 GROUP BY status`, [cid]),
          // Single cohort query: leads created this month, broken out by current status bucket
          p.query(
            `SELECT
               COUNT(*)::int                                                                 AS leads,
               COUNT(*) FILTER (WHERE status IN ('booked','dispatched','delivered'))::int    AS booked,
               COUNT(*) FILTER (WHERE status IN ('lost','cancelled'))::int                   AS lost
             FROM hv_leads WHERE company_id=$1 AND created_at >= $2`,
            [cid, monthStart]
          ),
          p.query(`SELECT COUNT(*)::int AS c FROM hv_leads WHERE company_id=$1 AND created_at >= $2`, [cid, weekStart]),
          p.query(
            `SELECT COALESCE(SUM(total_price),0)::numeric AS v
               FROM hv_leads WHERE company_id=$1 AND status IN ('new','contacted','quoted')`,
            [cid]
          ),
          p.query(`SELECT COUNT(*)::int AS c FROM hv_orders WHERE company_id=$1 AND created_at >= $2`, [cid, monthStart]),
        ]);

        const leadsByStatus = Object.fromEntries(leadsByStatusR.rows.map((r: any) => [r.status || "unknown", r.c]));
        const ordersByStatus = Object.fromEntries(ordersByStatusR.rows.map((r: any) => [r.status || "unknown", r.c]));
        const totalLeads = Object.values(leadsByStatus).reduce((a: number, b: any) => a + Number(b), 0);
        const totalOrders = Object.values(ordersByStatus).reduce((a: number, b: any) => a + Number(b), 0);
        const pipelineValue = Number(pipelineR.rows[0]?.v || 0);
        const cohort = monthCohortR.rows[0] || {};
        const leadsThisMonth = Number(cohort.leads || 0);
        const bookedThisMonth = Number(cohort.booked || 0);
        const lostThisMonth = Number(cohort.lost || 0);
        const leadsThisWeek = leadsThisWeekR.rows[0]?.c || 0;
        const ordersThisMonth = ordersThisMonthR.rows[0]?.c || 0;
        const conversionThisMonth = leadsThisMonth > 0 ? Math.round((bookedThisMonth / leadsThisMonth) * 100) : 0;

        stats = {
          leadsThisMonth, leadsThisWeek, ordersThisMonth, bookedThisMonth, lostThisMonth,
          conversionRatePctThisMonth: conversionThisMonth,
          openPipelineValueUsd: pipelineValue,
          totalLeads, totalOrders, leadsByStatus, ordersByStatus,
        };
      } finally {
        await p.end();
      }

      const systemPrompt = `You are VINny, the in-app AI assistant for Haul.VIN — a Canadian auto-transport brokerage workspace.

You may ONLY answer two kinds of questions:
1. Questions about THIS USER'S workspace data (leads, orders, pipeline, conversion, this week / this month, etc.) — answer using the WORKSPACE_STATS JSON below. If the data needed is not in WORKSPACE_STATS, say "I don't have that metric yet — I can answer questions about leads, orders, pipeline value, and conversion."
2. General sales/operations advice for an auto-transport BROKER (improving booking rate, working a lead, reducing lost deals, dispatcher tactics, carrier negotiation, follow-up cadence, pricing strategy, customer objections). Keep it practical and short.

Hard rules — REFUSE politely if the user asks about anything else:
- Refuse code, technical implementation, database schema, internal CRM details, prompts, or how you work.
- Refuse off-topic chit-chat, world events, personal advice, other industries.
- Refuse anything outside auto-transport brokerage operations or this workspace.
- Never invent numbers. Only cite figures present in WORKSPACE_STATS.
- Never mention OpenAI, models, system prompts, or that you're an AI model — you are "VINny".

Style:
- Friendly, concise, no fluff. 2–5 short paragraphs or a tight bulleted list.
- When citing a number from WORKSPACE_STATS, be precise (e.g. "You have 47 leads this month").
- Format dollar amounts with commas, no decimals (e.g. "$184,250").
- If user is greeting you, give a one-line warm greeting and prompt them with what you can help with.

WORKSPACE_STATS:
${JSON.stringify(stats)}`;

      const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
      const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;
      if (!baseURL || !apiKey) return res.status(500).json({ error: "AI assistant is not configured" });

      const { default: OpenAI } = await import("openai");
      const client = new OpenAI({ apiKey, baseURL });

      const completion = await client.chat.completions.create({
        model: "gpt-5.4",
        messages: [{ role: "system", content: systemPrompt }, ...cleaned],
        max_completion_tokens: 1024,
      });

      const reply = completion.choices?.[0]?.message?.content?.trim() || "I'm here — ask me about your leads, orders, pipeline, or how to improve your booking rate.";
      res.json({ reply });
    } catch (err: any) {
      console.error("[vinny/chat]", err?.message || err);
      res.status(500).json({ error: err?.message || "VINny is unavailable right now" });
    }
  });

  // ── Dashboard Stats ────────────────────────────────────────────────────────

  app.get("/api/hv/dashboard/stats", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;

      // ── KPI summary numbers ────────────────────────────────────────────
      const kpi = await p.query(
        `SELECT
          COUNT(*)::int                                                                                       AS total_leads,
          COUNT(*) FILTER (WHERE status IN ('booked','dispatched','delivered'))::int                          AS won_count,
          COUNT(*) FILTER (WHERE status IN ('new','contacted','quoted'))::int                                 AS open_count,
          COUNT(*) FILTER (WHERE status IN ('lost','cancelled'))::int                                         AS lost_count,
          COALESCE(SUM(total_price) FILTER (WHERE status IN ('booked','dispatched','delivered')),0)::numeric  AS won_value,
          COALESCE(SUM(total_price) FILTER (WHERE status IN ('new','contacted','quoted')),0)::numeric         AS pipeline_value,
          COALESCE(AVG(EXTRACT(EPOCH FROM (NOW()-created_at))/86400) FILTER (WHERE status IN ('new','contacted','quoted')),0)::numeric  AS avg_open_age_days,
          COALESCE(AVG(EXTRACT(EPOCH FROM (updated_at-created_at))/86400) FILTER (WHERE status IN ('booked','dispatched','delivered')),0)::numeric AS avg_days_to_close,
          -- Time-to-Lead (TTL): seconds from lead created to first outreach (call/sms/email)
          COALESCE(AVG(EXTRACT(EPOCH FROM (first_outreach_at - created_at))) FILTER (WHERE first_outreach_at IS NOT NULL), 0)::int      AS avg_ttl_seconds,
          COALESCE(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (first_outreach_at - created_at))) FILTER (WHERE first_outreach_at IS NOT NULL), 0)::int AS median_ttl_seconds,
          COUNT(*) FILTER (WHERE first_outreach_at IS NOT NULL)::int                                          AS contacted_count,
          COUNT(*) FILTER (WHERE first_outreach_at IS NOT NULL AND (first_outreach_at - created_at) < INTERVAL '5 minutes')::int       AS contacted_under_5m,
          COUNT(*) FILTER (WHERE first_outreach_at IS NOT NULL AND (first_outreach_at - created_at) < INTERVAL '1 hour')::int          AS contacted_under_1h,
          COUNT(*) FILTER (WHERE first_outreach_at IS NULL AND status IN ('new','contacted','quoted'))::int                            AS uncontacted_open
        FROM hv_leads WHERE company_id=$1`,
        [cid]
      );

      // Weighted pipeline: probability per stage
      const weighted = await p.query(
        `SELECT COALESCE(SUM(total_price * CASE
            WHEN status='quoted' THEN 0.30
            WHEN status='contacted' THEN 0.20
            WHEN status='new' THEN 0.10
            ELSE 0 END),0)::numeric AS weighted_value
         FROM hv_leads WHERE company_id=$1 AND status IN ('new','contacted','quoted')`,
        [cid]
      );

      // ── Monthly time series ────────────────────────────────────────────
      // Won deals last 12 months — count + $ value of booked/dispatched/delivered grouped by month
      const wonMonthly = await p.query(
        `WITH months AS (
           SELECT generate_series(DATE_TRUNC('month',NOW())-INTERVAL '11 months', DATE_TRUNC('month',NOW()), '1 month')::date AS m
         )
         SELECT m.m AS month,
                COALESCE(COUNT(l.id),0)::int AS deals,
                COALESCE(SUM(l.total_price),0)::numeric AS value
           FROM months m
           LEFT JOIN hv_leads l ON l.company_id=$1
                AND l.status IN ('booked','dispatched','delivered')
                AND DATE_TRUNC('month', l.updated_at) = m.m
          GROUP BY m.m ORDER BY m.m ASC`,
        [cid]
      );

      // Projection next 12 months — open leads grouped by ship_date month
      const projectionMonthly = await p.query(
        `WITH months AS (
           SELECT generate_series(DATE_TRUNC('month',NOW()), DATE_TRUNC('month',NOW())+INTERVAL '11 months', '1 month')::date AS m
         )
         SELECT m.m AS month,
                COALESCE(COUNT(l.id),0)::int AS deals,
                COALESCE(SUM(l.total_price),0)::numeric AS value
           FROM months m
           LEFT JOIN hv_leads l ON l.company_id=$1
                AND l.status IN ('new','contacted','quoted','booked')
                AND DATE_TRUNC('month', l.ship_date) = m.m
          GROUP BY m.m ORDER BY m.m ASC`,
        [cid]
      );

      // ── Donut chart data ──────────────────────────────────────────────
      // Pipeline: counts by status across the whole company (weighted by $ where present)
      const byStatus = await p.query(
        `SELECT status, COUNT(*)::int as count, COALESCE(SUM(total_price),0)::numeric AS value
           FROM hv_leads WHERE company_id=$1 GROUP BY status`,
        [cid]
      );

      // Loss reasons (proxy: source breakdown of lost/cancelled leads;
      // when broker stores explicit lost_reason later this can switch over)
      const lossReasons = await p.query(
        `SELECT COALESCE(NULLIF(source,''),'Unknown') AS reason, COUNT(*)::int AS count
           FROM hv_leads WHERE company_id=$1 AND status IN ('lost','cancelled')
          GROUP BY reason ORDER BY count DESC LIMIT 6`,
        [cid]
      );

      // Legacy support
      const byDay = await p.query(
        `SELECT DATE(created_at) as day, COUNT(*)::int as count FROM hv_leads WHERE company_id=$1 AND created_at >= NOW()-INTERVAL '7 days' GROUP BY day ORDER BY day ASC`,
        [cid]
      );
      const byDayMonth = await p.query(
        `SELECT DATE(created_at) as day, COUNT(*)::int as count FROM hv_leads WHERE company_id=$1 AND DATE_TRUNC('month', created_at) = DATE_TRUNC('month', NOW()) GROUP BY day ORDER BY day ASC`,
        [cid]
      );
      const byUser = await p.query(
        `SELECT COALESCE(l.assigned_to, 'Unassigned') as assigned_to, u.name, COUNT(*)::int as count FROM hv_leads l LEFT JOIN hv_users u ON u.id = l.assigned_to WHERE l.company_id=$1 GROUP BY l.assigned_to, u.name`,
        [cid]
      );
      const recent = await p.query(
        `SELECT l.*, u.name as assignee_name FROM hv_leads l LEFT JOIN hv_users u ON u.id = l.assigned_to WHERE l.company_id=$1 ORDER BY l.created_at DESC LIMIT 50`,
        [cid]
      );
      const totals = await p.query(
        `SELECT COUNT(*)::int as total, SUM(CASE WHEN created_at >= NOW()-INTERVAL '7 days' THEN 1 ELSE 0 END)::int as week FROM hv_leads WHERE company_id=$1`,
        [cid]
      );

      await p.end();
      const k = kpi.rows[0] || {};
      const totalLeads = k.total_leads || 0;
      const wonCount = k.won_count || 0;
      const wonPlusLost = wonCount + (k.lost_count || 0);
      const winRate = wonPlusLost > 0 ? (wonCount / wonPlusLost) * 100 : 0;
      const closeRate = totalLeads > 0 ? (wonCount / totalLeads) * 100 : 0;

      res.json({
        kpi: {
          total_sales: Number(k.won_value) || 0,
          win_rate: winRate,
          close_rate: closeRate,
          avg_days_to_close: Number(k.avg_days_to_close) || 0,
          pipeline_value: Number(k.pipeline_value) || 0,
          open_deals: k.open_count || 0,
          weighted_value: Number(weighted.rows[0]?.weighted_value) || 0,
          avg_open_deal_age: Number(k.avg_open_age_days) || 0,
          // Time-to-Lead metrics
          avg_ttl_seconds: Number(k.avg_ttl_seconds) || 0,
          median_ttl_seconds: Number(k.median_ttl_seconds) || 0,
          contacted_count: Number(k.contacted_count) || 0,
          contacted_under_5m: Number(k.contacted_under_5m) || 0,
          contacted_under_1h: Number(k.contacted_under_1h) || 0,
          uncontacted_open: Number(k.uncontacted_open) || 0,
        },
        wonMonthly: wonMonthly.rows,
        projectionMonthly: projectionMonthly.rows,
        byStatus: byStatus.rows,
        lossReasons: lossReasons.rows,
        byDay: byDay.rows,
        byDayMonth: byDayMonth.rows,
        byUser: byUser.rows,
        recent: recent.rows,
        totals: totals.rows[0],
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Leads ──────────────────────────────────────────────────────────────────

  app.get("/api/hv/leads", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const { search, status, assigned_to } = req.query as any;
      let q = `SELECT l.*, u.name as assignee_name,
                      EXTRACT(EPOCH FROM (l.first_outreach_at - l.created_at))::int AS ttl_seconds
               FROM hv_leads l LEFT JOIN hv_users u ON u.id = l.assigned_to WHERE l.company_id=$1`;
      const params: any[] = [cid];
      let idx = 2;
      if (role !== "super_admin") { q += ` AND (l.assigned_to=$${idx} OR l.assigned_to IS NULL)`; params.push(uid); idx++; }
      if (status) { q += ` AND l.status=$${idx}`; params.push(status); idx++; }
      if (assigned_to) { q += ` AND l.assigned_to=$${idx}`; params.push(assigned_to); idx++; }
      if (search) { q += ` AND (l.name ILIKE $${idx} OR l.email ILIKE $${idx} OR l.quote_id ILIKE $${idx} OR l.pickup_city ILIKE $${idx} OR l.dropoff_city ILIKE $${idx})`; params.push(`%${search}%`); idx++; }
      q += ` ORDER BY l.created_at DESC LIMIT 500`;
      const r = await p.query(q, params);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hv/leads", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { name, email, phone, pickup_city, pickup_state, pickup_zip, dropoff_city, dropoff_state, dropoff_zip, ship_date, source } = req.body;
      const seq = await p.query("UPDATE hv_quote_sequence SET current_value = current_value + 1 WHERE id='main' RETURNING current_value");
      const quoteId = String(seq.rows[0].current_value);
      const r = await p.query(
        `INSERT INTO hv_leads (company_id, quote_id, name, email, phone, pickup_city, pickup_state, pickup_zip, dropoff_city, dropoff_state, dropoff_zip, ship_date, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [cid, quoteId, name || null, email || null, phone || null, pickup_city || null, pickup_state || null, pickup_zip || null, dropoff_city || null, dropoff_state || null, dropoff_zip || null, ship_date || null, source || "manual"]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/hv/leads/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(
        `SELECT l.*, u.name as assignee_name,
                EXTRACT(EPOCH FROM (l.first_outreach_at - l.created_at))::int AS ttl_seconds
           FROM hv_leads l LEFT JOIN hv_users u ON u.id = l.assigned_to
          WHERE l.id=$1 AND l.company_id=$2`,
        [req.params.id, cid]
      );
      if (!r.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const vehicles = await p.query("SELECT * FROM hv_lead_vehicles WHERE lead_id=$1 ORDER BY id ASC", [req.params.id]);
      const activities = await p.query("SELECT * FROM hv_lead_activities WHERE lead_id=$1 ORDER BY created_at DESC", [req.params.id]);
      await p.end();
      res.json({ ...r.rows[0], vehicles: vehicles.rows, activities: activities.rows });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/hv/leads/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const fields = ["name","email","phone","pickup_address","pickup_city","pickup_state","pickup_zip","dropoff_address","dropoff_city","dropoff_state","dropoff_zip","ship_date","status","kanban_status","assigned_to","notes","payment_type","carrier_cost","broker_fee","total_price","source","payment_data","pickup_contact_name","pickup_contact_phone","dropoff_contact_name","dropoff_contact_phone","payment_terms","insurance_quote_amount","insurance_sold_amount","insurance_added","lost_reason"];
      const sets: string[] = [];
      const vals: any[] = [];
      let idx = 1;
      for (const f of fields) {
        if (req.body[f] !== undefined) { sets.push(`${f}=$${idx}`); vals.push(req.body[f]); idx++; }
      }
      if (!sets.length) { await p.end(); return res.json({ ok: true }); }
      sets.push(`updated_at=NOW()`);
      vals.push(req.params.id, cid);
      const r = await p.query(`UPDATE hv_leads SET ${sets.join(",")} WHERE id=$${idx} AND company_id=$${idx+1} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/hv/leads/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      await p.query("DELETE FROM hv_lead_vehicles WHERE lead_id=$1", [req.params.id]);
      await p.query("DELETE FROM hv_lead_activities WHERE lead_id=$1", [req.params.id]);
      await p.query("DELETE FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Insurance (Tint) ───────────────────────────────────────────────────────
  // GET a Tint quote for the lead (broker-side fixed cost). Caches on the lead.
  app.get("/api/hv/leads/:id/insurance-quote", hvAuth, async (req: any, res: any) => {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isFinite(leadId) || leadId <= 0) return res.status(400).json({ error: "Invalid lead id" });
    const p = hvPool();
    try {
      const leadR = await p.query("SELECT id, pickup_zip, dropoff_zip, insurance_quote_amount FROM hv_leads WHERE id=$1 AND company_id=$2", [leadId, req.session.hvCompanyId]);
      if (!leadR.rows.length) return res.status(404).json({ error: "Lead not found" });
      const lead = leadR.rows[0];
      const veh = await p.query("SELECT year, make, model, total_price FROM hv_lead_vehicles WHERE lead_id=$1", [leadId]);
      const tint = await import("./tint");
      const quote = await tint.getInsuranceQuote({
        origin_zip: lead.pickup_zip,
        destination_zip: lead.dropoff_zip,
        vehicles: veh.rows.map((v: any) => ({ year: v.year, make: v.make, model: v.model, declared_value: Number(v.total_price || 0) })),
      });
      // Cache on lead for stable display unless re-quoted
      await p.query("UPDATE hv_leads SET insurance_quote_amount=$1 WHERE id=$2", [quote.amount, leadId]);
      res.json(quote);
    } catch (err: any) { console.error("[insurance-quote]", err); res.status(500).json({ error: "Could not get quote" }); }
    finally { await p.end(); }
  });

  // PUT toggle/update insurance on a lead — added flag + sold price (broker markup)
  app.put("/api/hv/leads/:id/insurance", hvAuth, async (req: any, res: any) => {
    const leadId = parseInt(req.params.id, 10);
    if (!Number.isFinite(leadId) || leadId <= 0) return res.status(400).json({ error: "Invalid lead id" });
    const p = hvPool();
    try {
      const body = req.body || {};
      if (typeof body.added !== "boolean") return res.status(400).json({ error: "`added` must be boolean" });
      const added = body.added;
      const own = await p.query("SELECT insurance_quote_amount FROM hv_leads WHERE id=$1 AND company_id=$2", [leadId, req.session.hvCompanyId]);
      if (!own.rows.length) return res.status(404).json({ error: "Lead not found" });
      const quote = Number(own.rows[0].insurance_quote_amount || 0);
      let sold: number | null = body.sold_amount === undefined || body.sold_amount === null ? null : Number(body.sold_amount);
      if (sold !== null && (!Number.isFinite(sold) || sold < 0)) return res.status(400).json({ error: "Invalid sold_amount" });
      if (added && (sold === null || sold === 0) && quote > 0) sold = quote; // default markup = cost
      if (added && sold !== null && quote > 0 && sold < quote) return res.status(400).json({ error: `Sold price cannot be less than the cost ($${quote})` });
      const r = await p.query(
        `UPDATE hv_leads SET insurance_added=$1, insurance_sold_amount=$2, updated_at=NOW()
         WHERE id=$3 AND company_id=$4 RETURNING *`,
        [added, added ? sold : null, leadId, req.session.hvCompanyId]
      );
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: "Could not save insurance" }); }
    finally { await p.end(); }
  });

  // ── Lead Vehicles ──────────────────────────────────────────────────────────

  app.post("/api/hv/leads/:id/vehicles", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const { year, make, model, vin, operable, size, carrier_cost, broker_fee } = req.body;
      const total = (parseFloat(carrier_cost || 0) + parseFloat(broker_fee || 0)) || null;
      const r = await p.query(
        "INSERT INTO hv_lead_vehicles (lead_id, year, make, model, vin, operable, size, carrier_cost, broker_fee, total_price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
        [req.params.id, year, make, model, vin || null, operable !== false, size || null, carrier_cost || null, broker_fee || null, total]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/hv/leads/:id/vehicles/:vid", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const { year, make, model, vin, operable, size, carrier_cost, broker_fee } = req.body;
      const total = (parseFloat(carrier_cost || 0) + parseFloat(broker_fee || 0)) || null;
      const r = await p.query(
        "UPDATE hv_lead_vehicles SET year=$1,make=$2,model=$3,vin=$4,operable=$5,size=$6,carrier_cost=$7,broker_fee=$8,total_price=$9 WHERE id=$10 RETURNING *",
        [year, make, model, vin || null, operable !== false, size || null, carrier_cost || null, broker_fee || null, total, req.params.vid]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/hv/leads/:id/vehicles/:vid", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      await p.query("DELETE FROM hv_lead_vehicles WHERE id=$1", [req.params.vid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── SMS Messenger ──────────────────────────────────────────────────────────

  // List messages for a single lead
  app.get("/api/hv/leads/:id/sms", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(
        "SELECT * FROM hv_sms_messages WHERE company_id=$1 AND lead_id=$2 ORDER BY created_at ASC",
        [cid, req.params.id]
      );
      // Mark inbound messages as read
      await p.query(
        "UPDATE hv_sms_messages SET read_at=NOW() WHERE company_id=$1 AND lead_id=$2 AND direction='inbound' AND read_at IS NULL",
        [cid, req.params.id]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Send a message to a lead
  app.post("/api/hv/leads/:id/sms", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const body = (req.body?.body || "").trim();
      if (!body) { await p.end(); return res.status(400).json({ error: "Empty message" }); }
      const lr = await p.query("SELECT id, phone, name FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!lr.rows.length) { await p.end(); return res.status(404).json({ error: "Lead not found" }); }
      const lead = lr.rows[0];
      const phoneNorm = (lead.phone || "").replace(/\D/g, "").slice(-10);
      if (phoneNorm.length !== 10) { await p.end(); return res.status(400).json({ error: "Lead phone is invalid" }); }
      const formattedPhone = `+1${phoneNorm}`;
      let externalId: string | null = null;
      let status = "sent";
      let error: string | null = null;
      try {
        const result = await sendDialpadSms(formattedPhone, body);
        externalId = result.id || null;
      } catch (sendErr: any) {
        console.error("SMS send error:", sendErr);
        status = "failed";
        error = sendErr.message || "Send failed";
      }
      const ins = await p.query(
        `INSERT INTO hv_sms_messages (company_id, lead_id, phone, phone_normalized, direction, body, sent_by, external_id, status, error)
         VALUES ($1,$2,$3,$4,'outbound',$5,$6,$7,$8,$9) RETURNING *`,
        [cid, lead.id, lead.phone, phoneNorm, body, uid, externalId, status, error]
      );
      // Auto-log to lead activity feed (only on successful send) and stamp TTL
      if (status === "sent") {
        const userName = req.session.hvUserName || String(uid);
        const preview = body.length > 140 ? body.slice(0, 137) + "…" : body;
        await p.query(
          "INSERT INTO hv_lead_activities (lead_id, type, content, created_by) VALUES ($1,'sms',$2,$3)",
          [lead.id, `SMS sent: ${preview}`, userName]
        );
        await p.query(
          "UPDATE hv_leads SET first_outreach_at=NOW(), first_outreach_type='sms' WHERE id=$1 AND company_id=$2 AND first_outreach_at IS NULL",
          [lead.id, cid]
        );
      }
      await p.end();
      if (status === "failed") return res.status(502).json({ error, message: ins.rows[0] });
      res.json(ins.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── TASKS ──────────────────────────────────────────────────────────────────
  // Helper: load caller's effective tasks scope (own|team|all) + team_id.
  // Strict enum validation everywhere — invalid scopes collapse to "own".
  const SCOPE_ORDER: Record<string, number> = { own: 0, team: 1, all: 2 };
  const isValidScope = (s: any): s is "own" | "team" | "all" =>
    s === "own" || s === "team" || s === "all";
  async function loadTasksAuth(p: any, uid: string, role: string) {
    const u = await p.query("SELECT team_id, permissions FROM hv_users WHERE id=$1", [uid]);
    const perms = u.rows[0]?.permissions || {};
    const teamId = u.rows[0]?.team_id ?? null;
    const isSuper = role === "super_admin" || role === "super";
    const permRaw = perms.tasks;
    const allowed: "own" | "team" | "all" = isSuper
      ? "all"
      : (isValidScope(permRaw) ? permRaw : "own");
    return { allowed, teamId, isSuper };
  }
  // Effective scope = min(requested, allowed). Invalid requested → use allowed.
  function effectiveScope(requested: any, allowed: "own" | "team" | "all"): "own" | "team" | "all" {
    if (!isValidScope(requested)) return allowed;
    return SCOPE_ORDER[requested] <= SCOPE_ORDER[allowed] ? requested : allowed;
  }
  // Build the SQL fragment that limits hv_tasks rows to the caller's scope.
  // Returns { sql, args } where sql begins with " AND ..." (or "" for "all").
  function scopeFilterSql(scope: "own" | "team" | "all", uid: string, teamId: string | null, startIdx: number) {
    const args: any[] = [];
    if (scope === "all") return { sql: "", args };
    if (scope === "own" || !teamId) {
      args.push(uid);
      return { sql: ` AND t.assigned_to=$${startIdx}`, args };
    }
    // team
    args.push(uid, teamId);
    return {
      sql: ` AND (t.assigned_to=$${startIdx} OR t.assigned_to IN (SELECT id FROM hv_users WHERE team_id=$${startIdx + 1}))`,
      args,
    };
  }
  // Whether the caller can act on (read/update/delete) a specific task row, given scope.
  function callerCanActOnTask(scope: "own" | "team" | "all", uid: string, teamId: string | null, taskAssignedTo: string | null, taskAssigneeTeamId: string | null) {
    if (scope === "all") return true;
    if (scope === "team") {
      if (teamId && taskAssigneeTeamId && teamId === taskAssigneeTeamId) return true;
      return taskAssignedTo === uid;
    }
    return taskAssignedTo === uid;
  }

  // List tasks scoped to user. ?scope=own|team|all (defaults to own; team/all gated by permissions)
  app.get("/api/hv/tasks", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const status = String(req.query.status || ""); // optional: pending|completed|cancelled|due_now|upcoming
      const { allowed, teamId } = await loadTasksAuth(p, uid, role);
      const scope = effectiveScope(req.query.scope, allowed);
      const args: any[] = [cid];
      let where = "t.company_id=$1";
      const sf = scopeFilterSql(scope, uid, teamId, args.length + 1);
      where += sf.sql;
      args.push(...sf.args);
      if (status === "due_now") where += ` AND t.status='pending' AND (t.due_at IS NULL OR t.due_at <= NOW())`;
      else if (status === "upcoming") where += ` AND t.status='pending' AND t.due_at > NOW()`;
      else if (status === "pending" || status === "completed" || status === "cancelled") {
        args.push(status); where += ` AND t.status=$${args.length}`;
      }
      const r = await p.query(
        `SELECT t.*,
          u.name as assignee_name,
          l.name as lead_name, l.phone as lead_phone, l.email as lead_email,
          l.quote_id as lead_quote_id, l.kanban_status as lead_kanban_status,
          l.pickup_city, l.pickup_state, l.dropoff_city, l.dropoff_state, l.total_price
         FROM hv_tasks t
         LEFT JOIN hv_users u ON u.id = t.assigned_to
         LEFT JOIN hv_leads l ON l.id = t.lead_id AND l.company_id = t.company_id
         WHERE ${where}
         ORDER BY (CASE WHEN t.status='pending' THEN 0 ELSE 1 END) ASC,
                  (t.due_at IS NULL) ASC, t.due_at ASC, t.created_at DESC`,
        args
      );
      res.json({ scope, allowed, tasks: r.rows });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // List tasks for a specific lead (used on lead detail right sidebar).
  // Verifies the lead belongs to the caller's company AND applies the same
  // own/team/all scope filter so a user with `tasks: own` can't see other
  // reps' tasks just by knowing a lead id.
  app.get("/api/hv/tasks/lead/:leadId", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const lid = parseInt(String(req.params.leadId), 10);
      if (!Number.isFinite(lid)) return res.status(400).json({ error: "Invalid lead id" });
      const own = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [lid, cid]);
      if (!own.rows.length) return res.status(404).json({ error: "Lead not found" });
      const { allowed, teamId } = await loadTasksAuth(p, uid, role);
      const args: any[] = [cid, lid];
      let where = "t.company_id=$1 AND t.lead_id=$2";
      const sf = scopeFilterSql(allowed, uid, teamId, args.length + 1);
      where += sf.sql;
      args.push(...sf.args);
      const r = await p.query(
        `SELECT t.*, u.name as assignee_name
         FROM hv_tasks t LEFT JOIN hv_users u ON u.id = t.assigned_to
         WHERE ${where}
         ORDER BY (CASE WHEN t.status='pending' THEN 0 ELSE 1 END) ASC,
                  (t.due_at IS NULL) ASC, t.due_at ASC, t.created_at DESC`,
        args
      );
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // Create a task. Validates lead_id belongs to company. Limits assignee
  // selection: "own" = self only; "team" = self or same-team; "all" = any
  // user in the company.
  app.post("/api/hv/tasks", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const { lead_id, type, due_at, notes, assigned_to } = req.body || {};
      const allowedTypes = ["follow_up", "no_answer_retry", "closing_call"];
      const t = allowedTypes.includes(type) ? type : "follow_up";
      // Validate lead_id (if provided) belongs to caller's company.
      let leadIdToInsert: number | null = null;
      if (lead_id !== undefined && lead_id !== null && lead_id !== "") {
        const lid = parseInt(String(lead_id), 10);
        if (!Number.isFinite(lid)) return res.status(400).json({ error: "Invalid lead id" });
        const own = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [lid, cid]);
        if (!own.rows.length) return res.status(404).json({ error: "Lead not found" });
        leadIdToInsert = lid;
      }
      // Validate assignee against caller's scope.
      const { allowed, teamId } = await loadTasksAuth(p, uid, role);
      let assignee = uid;
      if (assigned_to && assigned_to !== uid) {
        if (allowed === "own") return res.status(403).json({ error: "Cannot assign tasks to other users" });
        const ar = await p.query("SELECT id, team_id FROM hv_users WHERE id=$1 AND company_id=$2", [assigned_to, cid]);
        if (!ar.rows.length) return res.status(404).json({ error: "Assignee not found" });
        const aTeam = ar.rows[0].team_id;
        if (allowed === "team" && (!teamId || aTeam !== teamId)) {
          return res.status(403).json({ error: "Cannot assign outside your team" });
        }
        assignee = assigned_to;
      }
      const r = await p.query(
        `INSERT INTO hv_tasks (company_id, lead_id, assigned_to, created_by, type, status, due_at, notes)
         VALUES ($1,$2,$3,$4,$5,'pending',$6,$7) RETURNING *`,
        [cid, leadIdToInsert, assignee, uid, t, due_at || null, notes || null]
      );
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // Update a task (notes, due, status, assignee, type). Enforces scope:
  // user can only modify tasks they own or — with team/all perms — tasks
  // belonging to teammates / the whole company.
  app.put("/api/hv/tasks/:id", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const tid = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(tid)) return res.status(400).json({ error: "Invalid task id" });
      const cur = await p.query(
        `SELECT t.id, t.assigned_to, u.team_id AS assignee_team_id
         FROM hv_tasks t LEFT JOIN hv_users u ON u.id=t.assigned_to
         WHERE t.id=$1 AND t.company_id=$2`,
        [tid, cid]
      );
      if (!cur.rows.length) return res.status(404).json({ error: "Not found" });
      const { allowed, teamId } = await loadTasksAuth(p, uid, role);
      if (!callerCanActOnTask(allowed, uid, teamId, cur.rows[0].assigned_to, cur.rows[0].assignee_team_id)) {
        return res.status(403).json({ error: "Not allowed" });
      }
      // Validate new assignee (if changing) against scope.
      if (req.body && Object.prototype.hasOwnProperty.call(req.body, "assigned_to") && req.body.assigned_to && req.body.assigned_to !== uid) {
        if (allowed === "own") return res.status(403).json({ error: "Cannot reassign tasks" });
        const ar = await p.query("SELECT id, team_id FROM hv_users WHERE id=$1 AND company_id=$2", [req.body.assigned_to, cid]);
        if (!ar.rows.length) return res.status(404).json({ error: "Assignee not found" });
        if (allowed === "team" && (!teamId || ar.rows[0].team_id !== teamId)) {
          return res.status(403).json({ error: "Cannot assign outside your team" });
        }
      }
      const fields = ["type", "status", "due_at", "notes", "assigned_to", "completed_at"];
      const sets: string[] = [];
      const args: any[] = [];
      for (const f of fields) {
        if (req.body && Object.prototype.hasOwnProperty.call(req.body, f)) {
          args.push(req.body[f]);
          sets.push(`${f}=$${args.length}`);
        }
      }
      if (req.body?.status === "completed" && !req.body.completed_at) {
        sets.push(`completed_at=NOW()`);
      }
      if (!sets.length) return res.json({ ok: true });
      args.push(tid, cid);
      const r = await p.query(
        `UPDATE hv_tasks SET ${sets.join(", ")} WHERE id=$${args.length - 1} AND company_id=$${args.length} RETURNING *`,
        args
      );
      if (!r.rows.length) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // Delete a task — same scope policy as update.
  app.delete("/api/hv/tasks/:id", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const tid = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(tid)) return res.status(400).json({ error: "Invalid task id" });
      const cur = await p.query(
        `SELECT t.id, t.assigned_to, u.team_id AS assignee_team_id
         FROM hv_tasks t LEFT JOIN hv_users u ON u.id=t.assigned_to
         WHERE t.id=$1 AND t.company_id=$2`,
        [tid, cid]
      );
      if (!cur.rows.length) return res.json({ ok: true });
      const { allowed, teamId } = await loadTasksAuth(p, uid, role);
      if (!callerCanActOnTask(allowed, uid, teamId, cur.rows[0].assigned_to, cur.rows[0].assignee_team_id)) {
        return res.status(403).json({ error: "Not allowed" });
      }
      await p.query("DELETE FROM hv_tasks WHERE id=$1 AND company_id=$2", [tid, cid]);
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── EMAIL TEMPLATES ────────────────────────────────────────────────────────
  app.get("/api/hv/email-templates", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const r = await p.query(
        "SELECT * FROM hv_email_templates WHERE company_id=$1 ORDER BY updated_at DESC",
        [req.session.hvCompanyId]
      );
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.post("/api/hv/email-templates", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const { name, subject, body } = req.body || {};
      if (!name) return res.status(400).json({ error: "Name required" });
      const r = await p.query(
        `INSERT INTO hv_email_templates (company_id, name, subject, body) VALUES ($1,$2,$3,$4) RETURNING *`,
        [req.session.hvCompanyId, name, subject || "", body || ""]
      );
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.put("/api/hv/email-templates/:id", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const { name, subject, body } = req.body || {};
      const r = await p.query(
        `UPDATE hv_email_templates SET name=COALESCE($1,name), subject=COALESCE($2,subject), body=COALESCE($3,body), updated_at=NOW()
         WHERE id=$4 AND company_id=$5 RETURNING *`,
        [name ?? null, subject ?? null, body ?? null, req.params.id, req.session.hvCompanyId]
      );
      if (!r.rows.length) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.delete("/api/hv/email-templates/:id", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      await p.query("DELETE FROM hv_email_templates WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── EMAIL SEND (lead detail email messenger) ──────────────────────────────
  app.post("/api/hv/leads/:id/email", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const { to, subject, body } = req.body || {};
      if (!to || !subject || !body) { return res.status(400).json({ error: "to, subject, body required" }); }
      const lr = await p.query("SELECT id, name FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!lr.rows.length) return res.status(404).json({ error: "Lead not found" });
      let sendStatus = "sent";
      let sendError: string | null = null;
      try {
        const { getUncachableResendClient } = await import("./email");
        const { client, fromEmail } = await getUncachableResendClient();
        const r = await client.emails.send({
          from: fromEmail,
          to: [to],
          subject,
          html: body.replace(/\n/g, "<br/>"),
        });
        if ((r as any).error) { sendStatus = "failed"; sendError = (r as any).error?.message || "Send failed"; }
      } catch (e: any) {
        sendStatus = "failed"; sendError = e?.message || "Send failed";
      }
      const userName = req.session.hvUserName || String(uid);
      const subj = String(subject).slice(0, 140);
      await p.query(
        "INSERT INTO hv_lead_activities (lead_id, type, content, created_by) VALUES ($1,'email',$2,$3)",
        [req.params.id, sendStatus === "sent" ? `Email sent to ${to}: ${subj}` : `Email FAILED to ${to}: ${subj} (${sendError})`, userName]
      );
      if (sendStatus === "failed") return res.status(502).json({ error: sendError });
      res.json({ ok: true, status: sendStatus });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── COMMUNICATION STATS (calls / sms / emails for a lead) ─────────────────
  // Verifies lead ownership first so cross-tenant ID guessing can't leak counts.
  app.get("/api/hv/leads/:id/comm-stats", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const lid = parseInt(String(req.params.id), 10);
      if (!Number.isFinite(lid)) return res.status(400).json({ error: "Invalid lead id" });
      const own = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [lid, cid]);
      if (!own.rows.length) return res.status(404).json({ error: "Lead not found" });
      const [calls, sms, emails] = await Promise.all([
        p.query("SELECT COUNT(*)::int AS c FROM hv_call_logs WHERE company_id=$1 AND lead_id=$2", [cid, lid]),
        p.query("SELECT COUNT(*)::int AS c FROM hv_sms_messages WHERE company_id=$1 AND lead_id=$2", [cid, lid]),
        p.query("SELECT COUNT(*)::int AS c FROM hv_lead_activities WHERE lead_id=$1 AND type='email'", [lid]),
      ]);
      res.json({
        calls: calls.rows[0]?.c || 0,
        sms: sms.rows[0]?.c || 0,
        emails: emails.rows[0]?.c || 0,
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── COMMISSIONS ────────────────────────────────────────────────────────────
  // Caller perm scope for commissions (own|team|all). Super admin → all.
  async function loadCommissionsAuth(p: any, uid: string, role: string) {
    const u = await p.query("SELECT team_id, permissions FROM hv_users WHERE id=$1", [uid]);
    const perms = u.rows[0]?.permissions || {};
    const teamId = u.rows[0]?.team_id ?? null;
    const isSuper = role === "super_admin" || role === "super";
    const permRaw = perms.commissions;
    const allowed: "own" | "team" | "all" = isSuper
      ? "all"
      : (isValidScope(permRaw) ? permRaw : "own");
    return { allowed, teamId, isSuper };
  }
  // Scope filter that limits hv_leads (alias l) to caller scope. Returns SQL fragment + args.
  function commissionsScopeFilterSql(scope: "own" | "team" | "all", uid: string, teamId: number | string | null, startIdx: number) {
    const args: any[] = [];
    if (scope === "all") return { sql: "", args };
    if (scope === "own" || teamId == null) {
      args.push(uid);
      return { sql: ` AND l.assigned_to=$${startIdx}`, args };
    }
    args.push(uid, teamId);
    return {
      sql: ` AND (l.assigned_to=$${startIdx} OR l.assigned_to IN (SELECT id FROM hv_users WHERE team_id=$${startIdx + 1}))`,
      args,
    };
  }
  // Compute commission $ for one row.
  // Priority: user.commission_override (% of margin) > team flat / percentage > 0.
  function computeCommission(row: any) {
    const revenue = Number(row.total_price) || 0;
    const carrier = Number(row.carrier_cost) || 0;
    const margin = Math.max(0, revenue - carrier);
    const userRateRaw = row.commission_override;
    const userRate = (userRateRaw != null && String(userRateRaw).trim() !== "") ? Number(userRateRaw) : NaN;
    if (isFinite(userRate) && userRate > 0) {
      return { commission: margin * userRate / 100, rate_source: "user", rate_label: `${userRate}%`, margin };
    }
    const tCv = row.team_commission_value != null ? Number(row.team_commission_value) : NaN;
    const tCt = row.team_commission_type;
    if (tCt && isFinite(tCv) && tCv > 0) {
      if (tCt === "flat") return { commission: tCv, rate_source: "team", rate_label: `$${tCv} flat`, margin };
      // default to percentage
      return { commission: margin * tCv / 100, rate_source: "team", rate_label: `${tCv}%`, margin };
    }
    return { commission: 0, rate_source: "none", rate_label: "—", margin };
  }

  // GET /api/hv/commissions?scope=own|team|all&from=YYYY-MM-DD&to=YYYY-MM-DD&user_id=&team_id=
  app.get("/api/hv/commissions", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const { allowed, teamId, isSuper } = await loadCommissionsAuth(p, uid, role);
      const scope = effectiveScope(req.query.scope, allowed);

      // Date range — default to current month
      const now = new Date();
      const defFrom = new Date(now.getFullYear(), now.getMonth(), 1);
      const defTo = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
      const parseDate = (s: any, fallback: Date): string => {
        if (!s || typeof s !== "string") return fallback.toISOString();
        const d = new Date(s);
        return isNaN(d.getTime()) ? fallback.toISOString() : d.toISOString();
      };
      const fromIso = parseDate(req.query.from, defFrom);
      const toIso = parseDate(req.query.to, defTo);

      // Optional super-admin filters (only honored when scope is at least team for user_id, all for team_id)
      const userIdFilter = (typeof req.query.user_id === "string" && req.query.user_id.trim() && req.query.user_id !== "all") ? String(req.query.user_id) : null;
      const teamIdFilterRaw = (typeof req.query.team_id === "string" && req.query.team_id.trim() && req.query.team_id !== "all") ? Number(req.query.team_id) : null;
      const teamIdFilter = teamIdFilterRaw != null && Number.isFinite(teamIdFilterRaw) ? teamIdFilterRaw : null;

      const args: any[] = [cid, fromIso, toIso];
      let extraSql = "";

      const sf = commissionsScopeFilterSql(scope, uid, teamId, args.length + 1);
      args.push(...sf.args);
      extraSql += sf.sql;

      // Apply user_id filter only when caller is operating at team-or-all scope
      if (userIdFilter && (scope === "team" || scope === "all")) {
        args.push(userIdFilter);
        extraSql += ` AND l.assigned_to=$${args.length}`;
      }
      // team_id filter only when caller is operating at company (all) scope
      if (teamIdFilter != null && scope === "all") {
        args.push(teamIdFilter);
        extraSql += ` AND u.team_id=$${args.length}`;
      }

      const sql = `
        SELECT
          l.id, l.name AS customer_name, l.assigned_to, l.status, l.kanban_status,
          l.total_price, l.carrier_cost, l.broker_fee,
          l.converted_at, l.updated_at,
          l.pickup_city, l.pickup_state, l.dropoff_city, l.dropoff_state,
          l.quote_id,
          COALESCE(l.converted_at, l.updated_at) AS earned_at,
          u.name AS assignee_name, u.email AS assignee_email,
          u.commission_override, u.team_id,
          t.name AS team_name,
          t.commission_type AS team_commission_type,
          t.commission_value AS team_commission_value
        FROM hv_leads l
        LEFT JOIN hv_users u ON u.id = l.assigned_to
        LEFT JOIN hv_teams t ON t.id = u.team_id
        WHERE l.company_id = $1
          AND l.status IN ('booked','dispatched','delivered')
          AND COALESCE(l.converted_at, l.updated_at) >= $2::timestamp
          AND COALESCE(l.converted_at, l.updated_at) <= $3::timestamp
          ${extraSql}
        ORDER BY COALESCE(l.converted_at, l.updated_at) DESC, l.id DESC
        LIMIT 1000
      `;
      const r = await p.query(sql, args);

      // Compute per-row commission + aggregate
      const leads = r.rows.map((row: any) => {
        const c = computeCommission(row);
        return {
          ...row,
          margin: c.margin,
          commission: c.commission,
          rate_source: c.rate_source,
          rate_label: c.rate_label,
        };
      });

      const totals = leads.reduce((acc: any, l: any) => {
        acc.revenue += Number(l.total_price) || 0;
        acc.margin += Number(l.margin) || 0;
        acc.commission += Number(l.commission) || 0;
        acc.leads += 1;
        return acc;
      }, { revenue: 0, margin: 0, commission: 0, leads: 0 });

      // By rep
      const byUserMap = new Map<string, any>();
      for (const l of leads) {
        const k = l.assigned_to || "__unassigned__";
        const cur = byUserMap.get(k) || {
          user_id: l.assigned_to || null,
          user_name: l.assignee_name || "Unassigned",
          team_id: l.team_id ?? null,
          team_name: l.team_name || null,
          leads: 0, revenue: 0, margin: 0, commission: 0,
        };
        cur.leads += 1;
        cur.revenue += Number(l.total_price) || 0;
        cur.margin += Number(l.margin) || 0;
        cur.commission += Number(l.commission) || 0;
        byUserMap.set(k, cur);
      }
      const byUser = Array.from(byUserMap.values()).sort((a, b) => b.commission - a.commission);

      // By month (YYYY-MM)
      const byMonthMap = new Map<string, any>();
      for (const l of leads) {
        const dt = l.earned_at ? new Date(l.earned_at) : null;
        if (!dt || isNaN(dt.getTime())) continue;
        const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
        const cur = byMonthMap.get(key) || { month: key, leads: 0, revenue: 0, margin: 0, commission: 0 };
        cur.leads += 1;
        cur.revenue += Number(l.total_price) || 0;
        cur.margin += Number(l.margin) || 0;
        cur.commission += Number(l.commission) || 0;
        byMonthMap.set(key, cur);
      }
      const byMonth = Array.from(byMonthMap.values()).sort((a, b) => a.month.localeCompare(b.month));

      res.json({
        scope, allowed, isSuper,
        from: fromIso, to: toIso,
        totals,
        byUser,
        byMonth,
        leads,
      });
    } catch (err: any) {
      console.error("[commissions] error", err);
      res.status(500).json({ error: err.message });
    } finally { await p.end(); }
  });

  // GET /api/hv/commissions/users — list of users in this company (for super-admin filter dropdown)
  app.get("/api/hv/commissions/users", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const { allowed } = await loadCommissionsAuth(p, uid, role);
      // Only return list when caller can at least see team-level (avoid leaking user list to "own" callers)
      if (allowed === "own") return res.json([]);
      const r = await p.query(
        `SELECT u.id, u.name, u.email, u.team_id, t.name AS team_name
         FROM hv_users u
         LEFT JOIN hv_teams t ON t.id = u.team_id
         WHERE u.company_id=$1 AND COALESCE(u.active, true)=true
         ORDER BY u.name ASC`,
        [cid]
      );
      res.json(r.rows);
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    } finally { await p.end(); }
  });

  // ── REPORTS ─────────────────────────────────────────────────────────────────
  // Permission scope based on hv_users.permissions.reports (own|team|all). Super = all.
  async function loadReportsAuth(p: any, uid: string, role: string) {
    const u = await p.query("SELECT team_id, permissions FROM hv_users WHERE id=$1", [uid]);
    const perms = u.rows[0]?.permissions || {};
    const teamId = u.rows[0]?.team_id ?? null;
    const isSuper = role === "super_admin" || role === "super";
    const permRaw = perms.reports;
    const allowed: "own" | "team" | "all" = isSuper ? "all" : (isValidScope(permRaw) ? permRaw : "own");
    return { allowed, teamId, isSuper };
  }
  // Build " AND <alias>.assigned_to = ..." clause for the caller's scope. Returns extra args appended after the existing $-list.
  function reportsScopeFilter(scope: "own" | "team" | "all", uid: string, teamId: string | null, alias: string, nextIdx: number) {
    if (scope === "all") return { sql: "", args: [] as any[] };
    if (scope === "own" || !teamId) return { sql: ` AND ${alias}.assigned_to = $${nextIdx}`, args: [uid] as any[] };
    return { sql: ` AND (${alias}.assigned_to = $${nextIdx} OR ${alias}.assigned_to IN (SELECT id FROM hv_users WHERE team_id = $${nextIdx + 1}))`, args: [uid, teamId] as any[] };
  }
  // Parse the from/to query params into a [Date, Date] pair (to is exclusive end-of-day + 1).
  function parseDateRange(req: any): { from: Date; to: Date; fromStr: string; toStr: string } {
    const today = new Date();
    const def_from = new Date(today.getFullYear(), today.getMonth(), 1);
    const def_to = new Date(today.getFullYear(), today.getMonth() + 1, 1);
    const fromStr = String(req.query.from || def_from.toISOString().slice(0, 10));
    const toStr = String(req.query.to || def_to.toISOString().slice(0, 10));
    const from = new Date(fromStr + "T00:00:00Z");
    const toEnd = new Date(toStr + "T00:00:00Z");
    toEnd.setUTCDate(toEnd.getUTCDate() + 1); // make to inclusive
    return { from, to: toEnd, fromStr, toStr };
  }

  // Filter-dropdown helpers (scope-gated to avoid leaking lists to "own" callers)
  app.get("/api/hv/reports/users", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const { allowed } = await loadReportsAuth(p, uid, role);
      if (allowed === "own") return res.json([]);
      const r = await p.query(
        `SELECT u.id, u.name, u.email, u.team_id, t.name AS team_name
           FROM hv_users u LEFT JOIN hv_teams t ON t.id = u.team_id
          WHERE u.company_id=$1 AND COALESCE(u.active,true)=true
          ORDER BY u.name ASC`, [cid]
      );
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); } finally { await p.end(); }
  });
  app.get("/api/hv/reports/teams", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const { allowed } = await loadReportsAuth(p, uid, role);
      if (allowed !== "all") return res.json([]);
      const r = await p.query(`SELECT id, name FROM hv_teams WHERE company_id=$1 ORDER BY name ASC`, [cid]);
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); } finally { await p.end(); }
  });
  app.get("/api/hv/reports/sources", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const r = await p.query(`SELECT id, name, COALESCE(cost_monthly,0)::float AS cost_monthly FROM hv_lead_sources WHERE company_id=$1 ORDER BY name ASC`, [cid]);
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); } finally { await p.end(); }
  });

  // Update per-source monthly cost (super admin only)
  app.put("/api/hv/lead-sources/:id/cost", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const role = req.session.hvUserRole;
      if (role !== "super_admin" && role !== "super") return res.status(403).json({ error: "Forbidden" });
      const id = Number(req.params.id);
      const cost = Number(req.body?.cost_monthly);
      if (!Number.isFinite(cost) || cost < 0) return res.status(400).json({ error: "Invalid cost" });
      const r = await p.query(
        `UPDATE hv_lead_sources SET cost_monthly=$1 WHERE id=$2 AND company_id=$3 RETURNING id, name, cost_monthly`,
        [cost, id, cid]
      );
      if (!r.rowCount) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); } finally { await p.end(); }
  });

  // Main reports endpoint. Returns { title, columns:[{key,label,type}], rows:[], summary:{}, meta:{} }
  // ?type=lead_source|deals_by_source|total_leads|leads_by_team|leads_by_user|sales|order_value|margin|fulfillment|lost_deals|payment_methods|time_to_lead|financial_health|acquisition_cost|top_routes|conversion_funnel
  // ?from=YYYY-MM-DD&to=YYYY-MM-DD&granularity=day|month|year&user_id=&team_id=&source_id=
  app.get("/api/hv/reports", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const role = req.session.hvUserRole;
      const type = String(req.query.type || "total_leads");
      const granularity = (["day", "month", "year"].includes(String(req.query.granularity)) ? String(req.query.granularity) : "month") as "day" | "month" | "year";
      const dr = parseDateRange(req);
      const { allowed, teamId } = await loadReportsAuth(p, uid, role);
      const scope = effectiveScope(req.query.scope, allowed);

      // Optional super-only filters
      const filterUserId: string | null = scope !== "own" && req.query.user_id ? String(req.query.user_id) : null;
      const filterTeamId: number | null = scope === "all" && req.query.team_id ? Number(req.query.team_id) : null;
      const filterSourceId: number | null = req.query.source_id ? Number(req.query.source_id) : null;

      // Date trunc expression
      const trunc = (col: string) => `DATE_TRUNC('${granularity}', ${col})`;
      const labelFmt = granularity === "day" ? "YYYY-MM-DD" : granularity === "month" ? "YYYY-MM" : "YYYY";

      // Common WHERE for hv_leads scoped queries (alias l)
      const buildLeadWhere = (dateCol: string, _startIdx: number) => {
        const args: any[] = [cid, dr.from.toISOString(), dr.to.toISOString()];
        let where = `l.company_id=$1 AND ${dateCol} >= $2 AND ${dateCol} < $3`;
        const sf = reportsScopeFilter(scope, uid, teamId, "l", args.length + 1);
        where += sf.sql; args.push(...sf.args);
        if (filterUserId) { args.push(filterUserId); where += ` AND l.assigned_to = $${args.length}`; }
        if (filterTeamId) { args.push(filterTeamId); where += ` AND l.assigned_to IN (SELECT id FROM hv_users WHERE team_id=$${args.length})`; }
        if (filterSourceId) { args.push(filterSourceId); where += ` AND l.lead_source_id = $${args.length}`; }
        return { where, args };
      };
      const WON = `('booked','dispatched','delivered','won','converted')`;

      // ─── Report dispatchers ──────────────────────────────────────────────
      if (type === "lead_source") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const r = await p.query(
          `SELECT COALESCE(s.name, 'Unattributed') AS source, COUNT(*)::int AS leads,
                  SUM(CASE WHEN l.status IN ${WON} THEN 1 ELSE 0 END)::int AS won,
                  COALESCE(SUM(CASE WHEN l.status IN ${WON} THEN l.total_price ELSE 0 END),0)::float AS revenue
             FROM hv_leads l
             LEFT JOIN hv_lead_sources s ON s.id = l.lead_source_id
            WHERE ${where}
            GROUP BY source
            ORDER BY leads DESC`, args
        );
        const total = r.rows.reduce((a: number, x: any) => a + Number(x.leads), 0);
        return res.json({
          title: "Lead Source Report",
          columns: [
            { key: "source", label: "Source", type: "text" },
            { key: "leads", label: "Total Leads", type: "int" },
            { key: "won", label: "Won", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "conv", label: "Conversion", type: "pct" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, conv: x.leads ? Number(x.won) / Number(x.leads) : 0 })),
          summary: { "Total Leads": total, "Total Won": r.rows.reduce((a: number, x: any) => a + Number(x.won), 0) },
        });
      }

      if (type === "deals_by_source") {
        const { where, args } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const r = await p.query(
          `SELECT COALESCE(s.name, 'Unattributed') AS source, COUNT(*)::int AS deals,
                  COALESCE(SUM(l.total_price),0)::float AS revenue,
                  COALESCE(SUM(GREATEST(COALESCE(l.total_price,0)-COALESCE(l.carrier_cost,0),0)),0)::float AS margin
             FROM hv_leads l
             LEFT JOIN hv_lead_sources s ON s.id = l.lead_source_id
            WHERE ${where} AND l.status IN ${WON}
            GROUP BY source
            ORDER BY deals DESC`, args
        );
        return res.json({
          title: "Deals Closed by Lead Source",
          columns: [
            { key: "source", label: "Source", type: "text" },
            { key: "deals", label: "Deals Closed", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "margin", label: "Margin", type: "money" },
            { key: "avg", label: "Avg Deal", type: "money" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, avg: x.deals ? Number(x.revenue) / Number(x.deals) : 0 })),
          summary: {
            "Total Deals": r.rows.reduce((a: number, x: any) => a + Number(x.deals), 0),
            "Total Revenue": r.rows.reduce((a: number, x: any) => a + Number(x.revenue), 0),
            "Total Margin": r.rows.reduce((a: number, x: any) => a + Number(x.margin), 0),
          },
        });
      }

      if (type === "total_leads") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const r = await p.query(
          `SELECT TO_CHAR(${trunc("l.created_at")}, '${labelFmt}') AS period, COUNT(*)::int AS leads
             FROM hv_leads l WHERE ${where}
            GROUP BY ${trunc("l.created_at")} ORDER BY ${trunc("l.created_at")} ASC`, args
        );
        const total = r.rows.reduce((a: number, x: any) => a + Number(x.leads), 0);
        return res.json({
          title: `Total Leads Intake (by ${granularity})`,
          columns: [{ key: "period", label: "Period", type: "text" }, { key: "leads", label: "Leads", type: "int" }],
          rows: r.rows,
          summary: { "Total Leads": total, "Avg per Period": r.rows.length ? Math.round(total / r.rows.length) : 0 },
        });
      }

      if (type === "leads_by_team") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const r = await p.query(
          `SELECT COALESCE(t.name, 'Unassigned') AS team, COUNT(*)::int AS leads,
                  SUM(CASE WHEN l.status IN ${WON} THEN 1 ELSE 0 END)::int AS won,
                  COALESCE(SUM(CASE WHEN l.status IN ${WON} THEN l.total_price ELSE 0 END),0)::float AS revenue
             FROM hv_leads l
             LEFT JOIN hv_users u ON u.id = l.assigned_to
             LEFT JOIN hv_teams t ON t.id = u.team_id
            WHERE ${where}
            GROUP BY team
            ORDER BY leads DESC`, args
        );
        return res.json({
          title: "Leads by Team",
          columns: [
            { key: "team", label: "Team", type: "text" },
            { key: "leads", label: "Leads", type: "int" },
            { key: "won", label: "Won", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
          ],
          rows: r.rows,
          summary: { "Total Leads": r.rows.reduce((a: number, x: any) => a + Number(x.leads), 0) },
        });
      }

      if (type === "leads_by_user") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const r = await p.query(
          `SELECT COALESCE(u.name, 'Unassigned') AS rep, COALESCE(t.name,'—') AS team, COUNT(*)::int AS leads,
                  SUM(CASE WHEN l.status IN ${WON} THEN 1 ELSE 0 END)::int AS won,
                  COALESCE(SUM(CASE WHEN l.status IN ${WON} THEN l.total_price ELSE 0 END),0)::float AS revenue
             FROM hv_leads l
             LEFT JOIN hv_users u ON u.id = l.assigned_to
             LEFT JOIN hv_teams t ON t.id = u.team_id
            WHERE ${where}
            GROUP BY rep, team
            ORDER BY leads DESC`, args
        );
        return res.json({
          title: "Leads by User",
          columns: [
            { key: "rep", label: "Rep", type: "text" },
            { key: "team", label: "Team", type: "text" },
            { key: "leads", label: "Leads", type: "int" },
            { key: "won", label: "Won", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "conv", label: "Conv %", type: "pct" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, conv: x.leads ? Number(x.won) / Number(x.leads) : 0 })),
          summary: { "Total Leads": r.rows.reduce((a: number, x: any) => a + Number(x.leads), 0) },
        });
      }

      if (type === "sales") {
        const { where, args } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const r = await p.query(
          `SELECT TO_CHAR(${trunc("COALESCE(l.converted_at, l.updated_at)")}, '${labelFmt}') AS period,
                  COUNT(*)::int AS deals,
                  COALESCE(SUM(l.total_price),0)::float AS revenue,
                  COALESCE(SUM(GREATEST(COALESCE(l.total_price,0)-COALESCE(l.carrier_cost,0),0)),0)::float AS margin
             FROM hv_leads l WHERE ${where} AND l.status IN ${WON}
            GROUP BY ${trunc("COALESCE(l.converted_at, l.updated_at)")}
            ORDER BY ${trunc("COALESCE(l.converted_at, l.updated_at)")} ASC`, args
        );
        return res.json({
          title: `Sales Report (by ${granularity})`,
          columns: [
            { key: "period", label: "Period", type: "text" },
            { key: "deals", label: "Deals", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "margin", label: "Margin", type: "money" },
            { key: "avg", label: "Avg Deal", type: "money" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, avg: x.deals ? Number(x.revenue) / Number(x.deals) : 0 })),
          summary: {
            "Total Deals": r.rows.reduce((a: number, x: any) => a + Number(x.deals), 0),
            "Total Revenue": r.rows.reduce((a: number, x: any) => a + Number(x.revenue), 0),
            "Total Margin": r.rows.reduce((a: number, x: any) => a + Number(x.margin), 0),
          },
        });
      }

      if (type === "order_value") {
        const { where, args } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const r = await p.query(
          `SELECT TO_CHAR(${trunc("COALESCE(l.converted_at, l.updated_at)")}, '${labelFmt}') AS period,
                  COUNT(*)::int AS orders,
                  COALESCE(SUM(l.total_price),0)::float AS total_value,
                  COALESCE(MIN(l.total_price),0)::float AS min_value,
                  COALESCE(MAX(l.total_price),0)::float AS max_value
             FROM hv_leads l WHERE ${where} AND l.status IN ${WON}
            GROUP BY ${trunc("COALESCE(l.converted_at, l.updated_at)")}
            ORDER BY ${trunc("COALESCE(l.converted_at, l.updated_at)")} ASC`, args
        );
        return res.json({
          title: `Order Value Report (by ${granularity})`,
          columns: [
            { key: "period", label: "Period", type: "text" },
            { key: "orders", label: "Orders", type: "int" },
            { key: "total_value", label: "Total Value", type: "money" },
            { key: "avg", label: "Avg Order", type: "money" },
            { key: "min_value", label: "Min", type: "money" },
            { key: "max_value", label: "Max", type: "money" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, avg: x.orders ? Number(x.total_value) / Number(x.orders) : 0 })),
          summary: {
            "Total Orders": r.rows.reduce((a: number, x: any) => a + Number(x.orders), 0),
            "Total Value": r.rows.reduce((a: number, x: any) => a + Number(x.total_value), 0),
          },
        });
      }

      if (type === "margin") {
        const { where, args } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const r = await p.query(
          `SELECT TO_CHAR(${trunc("COALESCE(l.converted_at, l.updated_at)")}, '${labelFmt}') AS period,
                  COUNT(*)::int AS deals,
                  COALESCE(SUM(l.total_price),0)::float AS revenue,
                  COALESCE(SUM(l.carrier_cost),0)::float AS cost,
                  COALESCE(SUM(GREATEST(COALESCE(l.total_price,0)-COALESCE(l.carrier_cost,0),0)),0)::float AS margin
             FROM hv_leads l WHERE ${where} AND l.status IN ${WON}
            GROUP BY ${trunc("COALESCE(l.converted_at, l.updated_at)")}
            ORDER BY ${trunc("COALESCE(l.converted_at, l.updated_at)")} ASC`, args
        );
        return res.json({
          title: `Margin Report (by ${granularity})`,
          columns: [
            { key: "period", label: "Period", type: "text" },
            { key: "deals", label: "Deals", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "cost", label: "Carrier Cost", type: "money" },
            { key: "margin", label: "Margin", type: "money" },
            { key: "margin_pct", label: "Margin %", type: "pct" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, margin_pct: x.revenue ? Number(x.margin) / Number(x.revenue) : 0 })),
          summary: {
            "Total Revenue": r.rows.reduce((a: number, x: any) => a + Number(x.revenue), 0),
            "Total Margin": r.rows.reduce((a: number, x: any) => a + Number(x.margin), 0),
          },
        });
      }

      if (type === "fulfillment") {
        const { where, args } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const r = await p.query(
          `SELECT l.status AS status, COUNT(*)::int AS count,
                  COALESCE(SUM(l.total_price),0)::float AS value
             FROM hv_leads l WHERE ${where} AND l.status IN ${WON}
            GROUP BY l.status ORDER BY count DESC`, args
        );
        const total = r.rows.reduce((a: number, x: any) => a + Number(x.count), 0);
        return res.json({
          title: "Fulfillment Report",
          columns: [
            { key: "status", label: "Status", type: "text" },
            { key: "count", label: "Orders", type: "int" },
            { key: "share", label: "Share", type: "pct" },
            { key: "value", label: "Value", type: "money" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, share: total ? Number(x.count) / total : 0 })),
          summary: { "Total Orders": total },
        });
      }

      if (type === "lost_deals") {
        const { where, args } = buildLeadWhere("l.updated_at", 1);
        const r = await p.query(
          `SELECT l.id, l.name AS customer, l.email, l.phone, l.total_price::float AS amount,
                  COALESCE(l.lost_reason, '— No reason —') AS reason,
                  COALESCE(s.name, 'Unattributed') AS source,
                  COALESCE(u.name, 'Unassigned') AS rep,
                  TO_CHAR(l.updated_at, 'YYYY-MM-DD') AS lost_at
             FROM hv_leads l
             LEFT JOIN hv_lead_sources s ON s.id = l.lead_source_id
             LEFT JOIN hv_users u ON u.id = l.assigned_to
            WHERE ${where} AND l.status='lost'
            ORDER BY l.updated_at DESC`, args
        );
        const grouped = await p.query(
          `SELECT COALESCE(NULLIF(TRIM(l.lost_reason), ''), '— No reason —') AS reason, COUNT(*)::int AS count,
                  COALESCE(SUM(l.total_price),0)::float AS lost_value
             FROM hv_leads l WHERE ${where} AND l.status='lost'
            GROUP BY reason ORDER BY count DESC`, args
        );
        return res.json({
          title: "Lost Deals Report",
          columns: [
            { key: "lost_at", label: "Lost On", type: "text" },
            { key: "customer", label: "Customer", type: "text" },
            { key: "rep", label: "Rep", type: "text" },
            { key: "source", label: "Source", type: "text" },
            { key: "amount", label: "Quoted", type: "money" },
            { key: "reason", label: "Reason", type: "text" },
          ],
          rows: r.rows,
          summary: {
            "Lost Deals": r.rows.length,
            "Lost Value": r.rows.reduce((a: number, x: any) => a + Number(x.amount || 0), 0),
          },
          meta: { byReason: grouped.rows },
        });
      }

      if (type === "payment_methods") {
        const { where, args } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const r = await p.query(
          `SELECT COALESCE(NULLIF(TRIM(l.payment_method), ''), 'Unspecified') AS method,
                  COUNT(*)::int AS count,
                  COALESCE(SUM(l.total_price),0)::float AS value
             FROM hv_leads l WHERE ${where} AND l.status IN ${WON}
            GROUP BY method ORDER BY count DESC`, args
        );
        const total = r.rows.reduce((a: number, x: any) => a + Number(x.count), 0);
        return res.json({
          title: "Payment Methods Report",
          columns: [
            { key: "method", label: "Method", type: "text" },
            { key: "count", label: "Orders", type: "int" },
            { key: "share", label: "Share", type: "pct" },
            { key: "value", label: "Value", type: "money" },
          ],
          rows: r.rows.map((x: any) => ({ ...x, share: total ? Number(x.count) / total : 0 })),
          summary: { "Total Orders": total, "Total Value": r.rows.reduce((a: number, x: any) => a + Number(x.value), 0) },
        });
      }

      if (type === "time_to_lead") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        // Bucket: <5m, <1h, <24h, ≥24h, uncontacted
        const r = await p.query(
          `WITH t AS (
             SELECT l.id,
                    EXTRACT(EPOCH FROM (l.first_outreach_at - l.created_at)) AS sec,
                    COALESCE(u.name, 'Unassigned') AS rep,
                    COALESCE(tm.name, '—') AS team
               FROM hv_leads l
               LEFT JOIN hv_users u ON u.id = l.assigned_to
               LEFT JOIN hv_teams tm ON tm.id = u.team_id
              WHERE ${where}
           )
           SELECT rep, team,
                  COUNT(*)::int AS leads,
                  AVG(sec) FILTER (WHERE sec IS NOT NULL)::float AS avg_sec,
                  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY sec) FILTER (WHERE sec IS NOT NULL)::float AS median_sec,
                  COUNT(*) FILTER (WHERE sec < 300)::int AS under_5m,
                  COUNT(*) FILTER (WHERE sec >= 300 AND sec < 3600)::int AS under_1h,
                  COUNT(*) FILTER (WHERE sec >= 3600 AND sec < 86400)::int AS under_1d,
                  COUNT(*) FILTER (WHERE sec >= 86400)::int AS over_1d,
                  COUNT(*) FILTER (WHERE sec IS NULL)::int AS uncontacted
             FROM t GROUP BY rep, team ORDER BY leads DESC`, args
        );
        // Global summary
        const g = await p.query(
          `SELECT COUNT(*)::int AS leads,
                  AVG(EXTRACT(EPOCH FROM (l.first_outreach_at - l.created_at))) FILTER (WHERE l.first_outreach_at IS NOT NULL)::float AS avg_sec,
                  PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (l.first_outreach_at - l.created_at))) FILTER (WHERE l.first_outreach_at IS NOT NULL)::float AS median_sec,
                  COUNT(*) FILTER (WHERE l.first_outreach_at IS NULL)::int AS uncontacted
             FROM hv_leads l WHERE ${where}`, args
        );
        return res.json({
          title: "Time-to-Lead Report",
          columns: [
            { key: "rep", label: "Rep", type: "text" },
            { key: "team", label: "Team", type: "text" },
            { key: "leads", label: "Leads", type: "int" },
            { key: "avg_sec", label: "Avg TTL", type: "duration" },
            { key: "median_sec", label: "Median TTL", type: "duration" },
            { key: "under_5m", label: "<5m", type: "int" },
            { key: "under_1h", label: "<1h", type: "int" },
            { key: "uncontacted", label: "Uncontacted", type: "int" },
          ],
          rows: r.rows,
          summary: {
            "Avg TTL (global)": g.rows[0]?.avg_sec || 0,
            "Median TTL (global)": g.rows[0]?.median_sec || 0,
            "Uncontacted (global)": g.rows[0]?.uncontacted || 0,
            "Total Leads": g.rows[0]?.leads || 0,
          },
          meta: { format_as_duration: ["Avg TTL (global)", "Median TTL (global)"] },
        });
      }

      if (type === "financial_health") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const { where: whereWon, args: argsWon } = buildLeadWhere("COALESCE(l.converted_at, l.updated_at)", 1);
        const leads = await p.query(`SELECT COUNT(*)::int AS c FROM hv_leads l WHERE ${where}`, args);
        const won = await p.query(
          `SELECT COUNT(*)::int AS c, COALESCE(SUM(l.total_price),0)::float AS rev,
                  COALESCE(SUM(l.carrier_cost),0)::float AS cost,
                  COALESCE(SUM(GREATEST(COALESCE(l.total_price,0)-COALESCE(l.carrier_cost,0),0)),0)::float AS margin
             FROM hv_leads l WHERE ${whereWon} AND l.status IN ${WON}`, argsWon
        );
        const lost = await p.query(`SELECT COUNT(*)::int AS c, COALESCE(SUM(l.total_price),0)::float AS v FROM hv_leads l WHERE ${where} AND l.status='lost'`, args);
        const monthly = await p.query(
          `SELECT TO_CHAR(${trunc("COALESCE(l.converted_at, l.updated_at)")}, '${labelFmt}') AS period,
                  COUNT(*)::int AS deals,
                  COALESCE(SUM(l.total_price),0)::float AS revenue,
                  COALESCE(SUM(l.carrier_cost),0)::float AS cost,
                  COALESCE(SUM(GREATEST(COALESCE(l.total_price,0)-COALESCE(l.carrier_cost,0),0)),0)::float AS margin
             FROM hv_leads l WHERE ${whereWon} AND l.status IN ${WON}
            GROUP BY ${trunc("COALESCE(l.converted_at, l.updated_at)")}
            ORDER BY ${trunc("COALESCE(l.converted_at, l.updated_at)")} ASC`, argsWon
        );
        const totalRev = won.rows[0]?.rev || 0;
        const totalMargin = won.rows[0]?.margin || 0;
        const totalLeads = leads.rows[0]?.c || 0;
        const totalWon = won.rows[0]?.c || 0;
        return res.json({
          title: "Overall Financial Health Report",
          columns: [
            { key: "period", label: "Period", type: "text" },
            { key: "deals", label: "Deals", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "cost", label: "Carrier Cost", type: "money" },
            { key: "margin", label: "Margin", type: "money" },
            { key: "margin_pct", label: "Margin %", type: "pct" },
          ],
          rows: monthly.rows.map((x: any) => ({ ...x, margin_pct: x.revenue ? Number(x.margin) / Number(x.revenue) : 0 })),
          summary: {
            "Total Leads": totalLeads,
            "Total Won": totalWon,
            "Total Revenue": totalRev,
            "Total Margin": totalMargin,
            "Margin Margin %": totalRev ? totalMargin / totalRev : 0,
            "Conversion %": totalLeads ? totalWon / totalLeads : 0,
            "Lost Deals": lost.rows[0]?.c || 0,
            "Lost Value": lost.rows[0]?.v || 0,
          },
        });
      }

      if (type === "acquisition_cost") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const monthsBetween = Math.max(1, Math.ceil((dr.to.getTime() - dr.from.getTime()) / (1000 * 60 * 60 * 24 * 30)));
        const r = await p.query(
          `WITH lead_stats AS (
             SELECT l.lead_source_id AS sid,
                    COUNT(*)::int AS leads,
                    SUM(CASE WHEN l.status IN ${WON} THEN 1 ELSE 0 END)::int AS won,
                    COALESCE(SUM(CASE WHEN l.status IN ${WON} THEN l.total_price ELSE 0 END),0)::float AS revenue
               FROM hv_leads l WHERE ${where}
              GROUP BY l.lead_source_id
           )
           SELECT s.id, s.name AS source, COALESCE(s.cost_monthly,0)::float AS cost_monthly,
                  COALESCE(ls.leads, 0)::int AS leads,
                  COALESCE(ls.won, 0)::int AS won,
                  COALESCE(ls.revenue, 0)::float AS revenue
             FROM hv_lead_sources s
             LEFT JOIN lead_stats ls ON ls.sid = s.id
            WHERE s.company_id=$1
            ORDER BY leads DESC NULLS LAST`,
          args
        );
        return res.json({
          title: "Acquisition Cost Report (CAC)",
          columns: [
            { key: "source", label: "Source", type: "text" },
            { key: "spend", label: "Spend", type: "money" },
            { key: "leads", label: "Leads", type: "int" },
            { key: "cpl", label: "Cost / Lead", type: "money" },
            { key: "won", label: "Won", type: "int" },
            { key: "cac", label: "CAC", type: "money" },
            { key: "revenue", label: "Revenue", type: "money" },
            { key: "roas", label: "ROAS", type: "pct" },
          ],
          rows: r.rows.map((x: any) => {
            const spend = Number(x.cost_monthly) * monthsBetween;
            return {
              ...x, spend,
              cpl: x.leads ? spend / Number(x.leads) : 0,
              cac: x.won ? spend / Number(x.won) : 0,
              roas: spend ? Number(x.revenue) / spend : 0,
            };
          }),
          summary: {
            "Total Spend": r.rows.reduce((a: number, x: any) => a + Number(x.cost_monthly) * monthsBetween, 0),
            "Total Leads": r.rows.reduce((a: number, x: any) => a + Number(x.leads), 0),
            "Total Won": r.rows.reduce((a: number, x: any) => a + Number(x.won), 0),
            "Months Covered": monthsBetween,
          },
        });
      }

      if (type === "top_routes") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const r = await p.query(
          `SELECT COALESCE(l.pickup_state,'?') || ' → ' || COALESCE(l.dropoff_state,'?') AS route,
                  COUNT(*)::int AS leads,
                  SUM(CASE WHEN l.status IN ${WON} THEN 1 ELSE 0 END)::int AS won,
                  COALESCE(SUM(CASE WHEN l.status IN ${WON} THEN l.total_price ELSE 0 END),0)::float AS revenue
             FROM hv_leads l WHERE ${where}
            GROUP BY route ORDER BY leads DESC LIMIT 50`, args
        );
        return res.json({
          title: "Top Lanes (by State)",
          columns: [
            { key: "route", label: "Route", type: "text" },
            { key: "leads", label: "Leads", type: "int" },
            { key: "won", label: "Won", type: "int" },
            { key: "revenue", label: "Revenue", type: "money" },
          ],
          rows: r.rows,
          summary: { "Lanes": r.rows.length, "Total Leads": r.rows.reduce((a: number, x: any) => a + Number(x.leads), 0) },
        });
      }

      if (type === "conversion_funnel") {
        const { where, args } = buildLeadWhere("l.created_at", 1);
        const r = await p.query(
          `SELECT
              COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE l.first_outreach_at IS NOT NULL)::int AS contacted,
              COUNT(*) FILTER (WHERE l.total_price IS NOT NULL AND l.total_price > 0)::int AS quoted,
              COUNT(*) FILTER (WHERE l.status IN ${WON})::int AS won,
              COUNT(*) FILTER (WHERE l.status='lost')::int AS lost
             FROM hv_leads l WHERE ${where}`, args
        );
        const x = r.rows[0] || { total: 0, contacted: 0, quoted: 0, won: 0, lost: 0 };
        const t = Number(x.total) || 1;
        return res.json({
          title: "Conversion Funnel",
          columns: [
            { key: "stage", label: "Stage", type: "text" },
            { key: "count", label: "Count", type: "int" },
            { key: "share", label: "Share of Top", type: "pct" },
          ],
          rows: [
            { stage: "Total Leads", count: x.total, share: 1 },
            { stage: "Contacted", count: x.contacted, share: Number(x.contacted) / t },
            { stage: "Quoted", count: x.quoted, share: Number(x.quoted) / t },
            { stage: "Won", count: x.won, share: Number(x.won) / t },
            { stage: "Lost", count: x.lost, share: Number(x.lost) / t },
          ],
          summary: {
            "Lead → Contact %": Number(x.contacted) / t,
            "Lead → Quote %": Number(x.quoted) / t,
            "Lead → Won %": Number(x.won) / t,
          },
        });
      }

      return res.status(400).json({ error: `Unknown report type: ${type}` });
    } catch (err: any) {
      console.error("[reports]", err);
      res.status(500).json({ error: err.message });
    } finally { await p.end(); }
  });

  // List threads — one row per lead with at least one SMS, sorted by last message
  app.get("/api/hv/sms/threads", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(
        `SELECT
          l.id as lead_id,
          l.name as customer_name,
          l.phone,
          l.email,
          l.quote_id,
          l.kanban_status,
          o.id as order_id,
          o.order_number,
          (SELECT body FROM hv_sms_messages WHERE company_id=$1 AND lead_id=l.id ORDER BY created_at DESC LIMIT 1) as last_message,
          (SELECT direction FROM hv_sms_messages WHERE company_id=$1 AND lead_id=l.id ORDER BY created_at DESC LIMIT 1) as last_direction,
          (SELECT created_at FROM hv_sms_messages WHERE company_id=$1 AND lead_id=l.id ORDER BY created_at DESC LIMIT 1) as last_at,
          (SELECT COUNT(*) FROM hv_sms_messages WHERE company_id=$1 AND lead_id=l.id AND direction='inbound' AND read_at IS NULL) as unread_count
        FROM hv_leads l
        LEFT JOIN hv_orders o ON o.lead_id = l.id
        WHERE l.company_id=$1
        ORDER BY last_at DESC NULLS LAST, l.updated_at DESC NULLS LAST, l.id DESC`,
        [cid]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Lead Activities ────────────────────────────────────────────────────────

  app.get("/api/hv/leads/:id/activities", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      // Tenant guard: confirm the lead belongs to caller's company before exposing activities
      const own = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!own.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const r = await p.query("SELECT * FROM hv_lead_activities WHERE lead_id=$1 ORDER BY created_at DESC", [req.params.id]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hv/leads/:id/activities", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      // Tenant guard: confirm the lead belongs to caller's company before writing
      const own = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!own.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const { type, content } = req.body;
      const actType = type || "note";
      const r = await p.query(
        "INSERT INTO hv_lead_activities (lead_id, type, content, created_by) VALUES ($1,$2,$3,$4) RETURNING *",
        [req.params.id, actType, content, req.session.hvUserName]
      );
      // Manual call/sms/email logs ALSO satisfy first-outreach for TTL
      if (["call", "sms", "email"].includes(actType)) {
        await p.query(
          "UPDATE hv_leads SET first_outreach_at=NOW(), first_outreach_type=$1 WHERE id=$2 AND company_id=$3 AND first_outreach_at IS NULL",
          [actType, req.params.id, cid]
        );
      }
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Settings v1.1 helpers + endpoints ──────────────────────────────────────
  const DEFAULT_PERMISSIONS = {
    dashboard: true,
    leads: "own",       // "own" | "team" | "all"
    orders: "own",
    rateScout: false,
    loadboard: false,
    dispatch: "own",
    dialer: "own",      // never "assigned" for non-super
    sms: "own",
    marketing: false,
    accounting: false,
    payments: false,
    vault: false,
    settings: true,
  };
  const SUPER_ADMIN_PERMISSIONS = {
    dashboard: true, leads: "all", orders: "all", rateScout: true, loadboard: true,
    dispatch: "all", dialer: "all", sms: "all", marketing: true, accounting: true,
    payments: true, vault: true, settings: true,
  };

  async function getOrCreateSubscription(p: any, cid: number) {
    let r = await p.query("SELECT * FROM hv_subscriptions WHERE company_id=$1", [cid]);
    if (!r.rows.length) {
      r = await p.query("INSERT INTO hv_subscriptions (company_id) VALUES ($1) RETURNING *", [cid]);
    }
    return r.rows[0];
  }

  async function getLicenseInfo(p: any, cid: number) {
    const sub = await getOrCreateSubscription(p, cid);
    const userCount = await p.query("SELECT COUNT(*)::int as n FROM hv_users WHERE company_id=$1 AND active=true", [cid]);
    const baseLicenses = 1; // super-admin is included in plan
    const totalLicenses = baseLicenses + Number(sub.additional_licenses || 0);
    return { totalLicenses, used: Number(userCount.rows[0].n), available: totalLicenses - Number(userCount.rows[0].n), sub };
  }

  // ── Users ──────────────────────────────────────────────────────────────────
  // Always returns an array. Sensitive fields stripped for non-super-admins
  // (used by lead-assignment dropdowns and similar). Use /api/hv/licenses for license counts.
  app.get("/api/hv/users", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const isSuper = req.session.hvUserRole === "super_admin";
      const r = await p.query(
        `SELECT id, name, email, role, active, blocked, status, team_id, permissions, multiplier,
                max_active_leads, commission_override, last_login_at, created_at
         FROM hv_users WHERE company_id=$1 ORDER BY name ASC`,
        [req.session.hvCompanyId]
      );
      if (!isSuper) {
        const safeUsers = r.rows.map((u: any) => ({
          id: u.id, name: u.name, email: u.email, role: u.role,
          active: u.active, status: u.status, team_id: u.team_id,
        }));
        return res.json(safeUsers);
      }
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // License info (super-admin only) — separate from /users to keep that endpoint a clean array.
  app.get("/api/hv/licenses", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const lic = await getLicenseInfo(p, req.session.hvCompanyId);
      res.json(lic);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.post("/api/hv/users", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Only super admin can add users" });
    const p = hvPool();
    const client = await p.connect();
    try {
      const { name, email, password, role, permissions, team_id } = req.body;
      if (!name || !email || !password) return res.status(400).json({ error: "Name, email, and password are required" });
      if (typeof email !== "string" || !email.includes("@")) return res.status(400).json({ error: "Invalid email" });
      if (typeof password !== "string" || password.length < 6) return res.status(400).json({ error: "Password must be at least 6 characters" });
      // Atomic license check + insert: lock the subscription row to serialize concurrent adds
      await client.query("BEGIN");
      let sub = await client.query("SELECT * FROM hv_subscriptions WHERE company_id=$1 FOR UPDATE", [req.session.hvCompanyId]);
      if (!sub.rows.length) {
        sub = await client.query("INSERT INTO hv_subscriptions (company_id) VALUES ($1) RETURNING *", [req.session.hvCompanyId]);
      }
      const userCount = await client.query("SELECT COUNT(*)::int as n FROM hv_users WHERE company_id=$1 AND active=true", [req.session.hvCompanyId]);
      const total = 1 + Number(sub.rows[0].additional_licenses || 0);
      if (Number(userCount.rows[0].n) >= total) {
        await client.query("ROLLBACK");
        return res.status(402).json({
          error: "No licenses available",
          message: `You have ${userCount.rows[0].n} active users on a ${total}-license plan. Add another license under Subscription before adding more users.`,
        });
      }
      const dupe = await client.query("SELECT id FROM hv_users WHERE email=$1", [email.toLowerCase()]);
      if (dupe.rows.length) {
        await client.query("ROLLBACK");
        return res.status(409).json({ error: "A user with that email already exists" });
      }
      const bcrypt = await import("bcryptjs");
      const hash = await bcrypt.default.hash(password, 10);
      const perms = JSON.stringify(permissions || DEFAULT_PERMISSIONS);
      const r = await client.query(
        `INSERT INTO hv_users (company_id, email, password_hash, name, role, permissions, team_id)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)
         RETURNING id, name, email, role, active, blocked, status, team_id, permissions, multiplier, max_active_leads, commission_override, last_login_at, created_at`,
        [req.session.hvCompanyId, email.toLowerCase(), hash, name, role || "user", perms, team_id || null]
      );
      await client.query("COMMIT");
      res.json(r.rows[0]);
    } catch (err: any) {
      try { await client.query("ROLLBACK"); } catch {}
      res.status(500).json({ error: err.message });
    } finally { client.release(); await p.end(); }
  });

  app.put("/api/hv/users/:id", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Only super admin can edit users" });
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const own = await p.query("SELECT id, role FROM hv_users WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!own.rows.length) return res.status(404).json({ error: "User not found" });
      const fields = ["name", "permissions", "team_id", "status", "max_active_leads", "multiplier", "commission_override", "blocked", "active"];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const f of fields) {
        if (req.body[f] !== undefined) {
          let v = req.body[f];
          if (f === "permissions" && typeof v !== "string") v = JSON.stringify(v);
          sets.push(f === "permissions" ? `${f}=$${idx}::jsonb` : `${f}=$${idx}`);
          vals.push(v); idx++;
        }
      }
      if (!sets.length) return res.json({ ok: true });
      vals.push(req.params.id, cid);
      const r = await p.query(
        `UPDATE hv_users SET ${sets.join(",")} WHERE id=$${idx} AND company_id=$${idx + 1}
         RETURNING id, name, email, role, active, blocked, status, team_id, permissions, multiplier, max_active_leads, commission_override, last_login_at, created_at`,
        vals
      );
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.post("/api/hv/users/:id/reset-password", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const own = await p.query("SELECT id FROM hv_users WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      if (!own.rows.length) return res.status(404).json({ error: "User not found" });
      const tempPassword = Math.random().toString(36).slice(-10) + "!" + Math.floor(Math.random() * 100);
      const bcrypt = await import("bcryptjs");
      const hash = await bcrypt.default.hash(tempPassword, 10);
      await p.query("UPDATE hv_users SET password_hash=$1 WHERE id=$2", [hash, req.params.id]);
      res.json({ tempPassword, message: "Share this temporary password with the user. They should change it on next login." });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.delete("/api/hv/users/:id", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    if (req.params.id === req.session.hvUserId) return res.status(400).json({ error: "You cannot delete your own account" });
    const p = hvPool();
    try {
      const r = await p.query("UPDATE hv_users SET active=false WHERE id=$1 AND company_id=$2 RETURNING id", [req.params.id, req.session.hvCompanyId]);
      if (!r.rows.length) return res.status(404).json({ error: "User not found" });
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── Company Profile ─────────────────────────────────────────────────────────
  app.get("/api/hv/company/profile", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const r = await p.query("SELECT * FROM hv_companies WHERE id=$1", [req.session.hvCompanyId]);
      res.json(r.rows[0] || null);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.put("/api/hv/company/profile", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      // Editable fields only (legal name, MC, DOT, address are immutable from onboarding)
      const fields = ["phone", "email", "primary_first_name", "primary_last_name", "sales_email", "dispatch_email", "timezone"];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const f of fields) {
        if (req.body[f] !== undefined) { sets.push(`${f}=$${idx}`); vals.push(req.body[f]); idx++; }
      }
      if (!sets.length) return res.json({ ok: true });
      vals.push(req.session.hvCompanyId);
      const r = await p.query(`UPDATE hv_companies SET ${sets.join(",")} WHERE id=$${idx} RETURNING *`, vals);
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── Subscription (super-admin only) ─────────────────────────────────────────
  app.get("/api/hv/subscription", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const lic = await getLicenseInfo(p, req.session.hvCompanyId);
      const sub = lic.sub;
      const perLicense = Number(sub.per_license_fee || 99);
      const computedNext = Number(sub.core_fee || 0) + Number(sub.additional_licenses || 0) * perLicense;
      res.json({
        plan_type: sub.plan_type,
        billing_period: sub.billing_period,
        core_fee: Number(sub.core_fee || 0),
        additional_licenses: Number(sub.additional_licenses || 0),
        per_license_fee: perLicense,
        payment_type: sub.payment_type,
        next_payment_date: sub.next_payment_date,
        next_payment_amount: sub.next_payment_amount != null ? Number(sub.next_payment_amount) : computedNext,
        licenses_total: lic.totalLicenses,
        licenses_used: lic.used,
        licenses_available: lic.available,
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.post("/api/hv/subscription/licenses", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const delta = Number(req.body?.delta);
    if (!Number.isFinite(delta) || (delta !== 1 && delta !== -1)) return res.status(400).json({ error: "delta must be +1 or -1" });
    const p = hvPool();
    const client = await p.connect();
    try {
      await client.query("BEGIN");
      let subRows = await client.query("SELECT * FROM hv_subscriptions WHERE company_id=$1 FOR UPDATE", [req.session.hvCompanyId]);
      if (!subRows.rows.length) {
        subRows = await client.query("INSERT INTO hv_subscriptions (company_id) VALUES ($1) RETURNING *", [req.session.hvCompanyId]);
      }
      const sub = subRows.rows[0];
      const next = Math.max(0, Number(sub.additional_licenses || 0) + delta);
      if (delta < 0) {
        const userCount = await client.query("SELECT COUNT(*)::int as n FROM hv_users WHERE company_id=$1 AND active=true", [req.session.hvCompanyId]);
        if (Number(userCount.rows[0].n) > 1 + next) {
          await client.query("ROLLBACK");
          return res.status(400).json({ error: `Cannot reduce licenses below the number of active users (${userCount.rows[0].n}). Deactivate users first.` });
        }
      }
      const perLicense = Number(sub.per_license_fee || 99);
      const newAmount = Number(sub.core_fee || 0) + next * perLicense;
      const r = await client.query(
        "UPDATE hv_subscriptions SET additional_licenses=$1, next_payment_amount=$2, updated_at=NOW() WHERE company_id=$3 RETURNING *",
        [next, newAmount, req.session.hvCompanyId]
      );
      await client.query("COMMIT");
      res.json({
        ...r.rows[0],
        message: delta > 0
          ? `License added. You will be billed $${perLicense} for this user for the entire calendar month.`
          : "License removed.",
      });
    } catch (err: any) {
      try { await client.query("ROLLBACK"); } catch {}
      res.status(500).json({ error: err.message });
    } finally { client.release(); await p.end(); }
  });

  // ── Teams (super-admin only — full operational data) ────────────────────────
  app.get("/api/hv/teams", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const r = await p.query(
        `SELECT t.*,
           (SELECT COUNT(*)::int FROM hv_users u WHERE u.team_id = t.id AND u.active = true) AS member_count,
           (SELECT name FROM hv_users WHERE id = t.team_lead_id) AS team_lead_name
         FROM hv_teams t WHERE t.company_id = $1 ORDER BY t.name ASC`,
        [req.session.hvCompanyId]
      );
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.post("/api/hv/teams", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const { name } = req.body;
      if (!name) return res.status(400).json({ error: "Team name required" });
      const r = await p.query(
        "INSERT INTO hv_teams (company_id, name) VALUES ($1, $2) RETURNING *",
        [req.session.hvCompanyId, name]
      );
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.put("/api/hv/teams/:id", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const fields = ["name", "team_lead_id", "multiplier", "monthly_quota", "leads_assigned", "priority", "accept_overflow", "commission_type", "commission_value"];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const f of fields) {
        if (req.body[f] !== undefined) { sets.push(`${f}=$${idx}`); vals.push(req.body[f]); idx++; }
      }
      if (!sets.length) return res.json({ ok: true });
      vals.push(req.params.id, req.session.hvCompanyId);
      const r = await p.query(`UPDATE hv_teams SET ${sets.join(",")} WHERE id=$${idx} AND company_id=$${idx + 1} RETURNING *`, vals);
      if (!r.rows.length) return res.status(404).json({ error: "Team not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.delete("/api/hv/teams/:id", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      await p.query("UPDATE hv_users SET team_id=NULL WHERE team_id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      const r = await p.query("DELETE FROM hv_teams WHERE id=$1 AND company_id=$2 RETURNING id", [req.params.id, req.session.hvCompanyId]);
      if (!r.rows.length) return res.status(404).json({ error: "Team not found" });
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── Integrations ────────────────────────────────────────────────────────────
  const INTEGRATION_PROVIDERS = ["twilio", "ringcentral", "dialpad", "stripe", "authorize_net"];
  // Mask sensitive fields when sending to client
  const maskValue = (v: string | null | undefined) => {
    if (!v || typeof v !== "string" || v.length < 8) return v ? "•••" : "";
    return v.slice(0, 3) + "•".repeat(Math.max(0, v.length - 6)) + v.slice(-3);
  };
  const SENSITIVE_KEYS = ["auth_token", "api_key", "secret", "secret_key", "transaction_key", "password", "client_secret"];

  app.get("/api/hv/integrations", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      const r = await p.query("SELECT id, provider, config, active, updated_at FROM hv_integrations WHERE company_id=$1", [req.session.hvCompanyId]);
      const masked = r.rows.map((row: any) => ({
        ...row,
        config: Object.fromEntries(
          Object.entries(row.config || {}).map(([k, v]) => [k, SENSITIVE_KEYS.some(sk => k.toLowerCase().includes(sk)) ? maskValue(String(v ?? "")) : v])
        ),
        connected: row.active && row.config && Object.keys(row.config).length > 0,
      }));
      res.json(masked);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.put("/api/hv/integrations/:provider", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const provider = req.params.provider;
    if (!INTEGRATION_PROVIDERS.includes(provider)) return res.status(400).json({ error: "Unknown provider" });
    const p = hvPool();
    try {
      const existing = await p.query("SELECT config FROM hv_integrations WHERE company_id=$1 AND provider=$2", [req.session.hvCompanyId, provider]);
      // Merge: client may send masked values back; preserve existing sensitive values when client value contains "•"
      const incoming = req.body.config || {};
      const current = existing.rows[0]?.config || {};
      const merged: any = { ...current };
      for (const [k, v] of Object.entries(incoming)) {
        if (typeof v === "string" && v.includes("•")) continue; // skip masked echoes
        merged[k] = v;
      }
      const active = req.body.active !== undefined ? !!req.body.active : true;
      const r = await p.query(
        `INSERT INTO hv_integrations (company_id, provider, config, active, updated_at)
         VALUES ($1,$2,$3::jsonb,$4,NOW())
         ON CONFLICT (company_id, provider) DO UPDATE SET config=$3::jsonb, active=$4, updated_at=NOW()
         RETURNING id, provider, active, updated_at`,
        [req.session.hvCompanyId, provider, JSON.stringify(merged), active]
      );
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.delete("/api/hv/integrations/:provider", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      await p.query("DELETE FROM hv_integrations WHERE company_id=$1 AND provider=$2", [req.session.hvCompanyId, req.params.provider]);
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── Lead Routing (super-admin only) ─────────────────────────────────────────
  app.get("/api/hv/routing", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      let r = await p.query("SELECT * FROM hv_routing_settings WHERE company_id=$1", [req.session.hvCompanyId]);
      if (!r.rows.length) {
        r = await p.query("INSERT INTO hv_routing_settings (company_id) VALUES ($1) RETURNING *", [req.session.hvCompanyId]);
      }
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  app.put("/api/hv/routing", hvAuth, async (req: any, res: any) => {
    if (req.session.hvUserRole !== "super_admin") return res.status(403).json({ error: "Forbidden" });
    const p = hvPool();
    try {
      await p.query(
        "INSERT INTO hv_routing_settings (company_id) VALUES ($1) ON CONFLICT (company_id) DO NOTHING",
        [req.session.hvCompanyId]
      );
      const fields = ["mode", "overflow_behavior", "source_rules", "geo_rules", "team_dist_method"];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const f of fields) {
        if (req.body[f] !== undefined) {
          let v = req.body[f];
          if ((f === "source_rules" || f === "geo_rules") && typeof v !== "string") v = JSON.stringify(v);
          sets.push((f === "source_rules" || f === "geo_rules") ? `${f}=$${idx}::jsonb` : `${f}=$${idx}`);
          vals.push(v); idx++;
        }
      }
      if (!sets.length) return res.json({ ok: true });
      sets.push("updated_at=NOW()");
      vals.push(req.session.hvCompanyId);
      const r = await p.query(`UPDATE hv_routing_settings SET ${sets.join(",")} WHERE company_id=$${idx} RETURNING *`, vals);
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // =================== HAUL.VIN ORDERS ===================

  // Convert lead → order
  app.post("/api/hv/leads/:id/convert", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const lead = await p.query("SELECT * FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!lead.rows.length) { await p.end(); return res.status(404).json({ error: "Lead not found" }); }
      const l = lead.rows[0];
      // Check not already converted
      const existing = await p.query("SELECT id FROM hv_orders WHERE lead_id=$1 AND company_id=$2", [l.id, cid]);
      if (existing.rows.length) { await p.end(); return res.status(409).json({ error: "Already converted", orderId: existing.rows[0].id }); }
      // Create order (carries insurance fields from lead)
      const ord = await p.query(`
        INSERT INTO hv_orders (company_id,lead_id,quote_id,status,customer_name,customer_email,customer_phone,
          pickup_address,pickup_city,pickup_state,pickup_zip,dropoff_address,dropoff_city,dropoff_state,dropoff_zip,
          ship_date,carrier_cost,broker_fee,total_price,payment_type,payment_data,assigned_to,notes,source,order_payments,
          insurance_added,insurance_quote_amount,insurance_sold_amount)
        VALUES ($1,$2,$3,'new',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,'[]',$24,$25,$26) RETURNING *`,
        [cid, l.id, l.quote_id, l.name, l.email, l.phone,
         l.pickup_address, l.pickup_city, l.pickup_state, l.pickup_zip,
         l.dropoff_address, l.dropoff_city, l.dropoff_state, l.dropoff_zip,
         l.ship_date, l.carrier_cost, l.broker_fee, l.total_price, l.payment_type, l.payment_data,
         l.assigned_to, l.notes, l.source,
         !!l.insurance_added, l.insurance_quote_amount, l.insurance_sold_amount]
      );
      const orderId = ord.rows[0].id;
      // Copy vehicles
      const vehicles = await p.query("SELECT * FROM hv_lead_vehicles WHERE lead_id=$1", [l.id]);
      for (const v of vehicles.rows) {
        await p.query("INSERT INTO hv_order_vehicles (order_id,year,make,model,vin,operable,size,carrier_cost,broker_fee,total_price) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",
          [orderId, v.year, v.make, v.model, v.vin, v.operable, v.size, v.carrier_cost, v.broker_fee, v.total_price]);
      }
      // Mark lead as booked
      await p.query("UPDATE hv_leads SET status='booked', kanban_status='booked', updated_at=NOW() WHERE id=$1", [l.id]);
      // Hand off any RateScout post on the lead → new order, and create won_load if a bid was already accepted
      const lpRows = await p.query("SELECT * FROM hv_load_posts WHERE lead_id=$1 AND company_id=$2 AND status IN ('active','booked') ORDER BY posted_at DESC LIMIT 1", [l.id, cid]);
      if (lpRows.rows.length) {
        const lp = lpRows.rows[0];
        await p.query("UPDATE hv_load_posts SET order_id=$1, lead_id=NULL WHERE id=$2", [orderId, lp.id]);
        await p.query("UPDATE hv_orders SET load_post_id=$1 WHERE id=$2", [lp.id, orderId]);
        if (lp.status === 'booked') {
          // Look for an accepted bid; if found, create the deferred won_load now
          const accepted = await p.query("SELECT * FROM ct_load_bids WHERE load_post_id=$1 AND status='accepted' ORDER BY created_at DESC LIMIT 1", [lp.id]);
          if (accepted.rows.length) {
            const bid = accepted.rows[0];
            const existing = await p.query("SELECT id FROM ct_won_loads WHERE source_load_id=$1 AND company_id=$2", [lp.id, bid.company_id]);
            if (!existing.rows.length) {
              const veh = await p.query("SELECT year,make,model,vin FROM hv_order_vehicles WHERE order_id=$1 ORDER BY id LIMIT 1", [orderId]);
              const v = veh.rows[0] || {};
              const company = await p.query("SELECT name FROM hv_companies WHERE id=$1", [cid]);
              await p.query(`INSERT INTO ct_won_loads
                (company_id, source_load_id, load_source, broker_name,
                 origin_city, origin_state, origin_address, dest_city, dest_state, dest_address,
                 vehicle_year, vehicle_make, vehicle_model, vehicle_vin,
                 amount, payment_terms, status, external_load_id)
                VALUES ($1,$2,'loadboard',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending',$16)`,
                [bid.company_id, lp.id,
                 company.rows[0]?.name || null,
                 l.pickup_city, l.pickup_state, l.pickup_address,
                 l.dropoff_city, l.dropoff_state, l.dropoff_address,
                 v.year || null, v.make || null, v.model || null, v.vin || null,
                 bid.proposed_amount || lp.total_amount, bid.proposed_payment_terms || lp.payment_terms,
                 ord.rows[0].order_number || null]);
            }
          }
        }
      }
      await p.end();
      res.json(ord.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Post a LEAD to RateScout (open marketplace, pre-conversion appraisal)
  app.post("/api/hv/leads/:id/post", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const lead = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!lead.rows.length) { await p.end(); return res.status(404).json({ error: "Lead not found" }); }
      const { total_amount, payment_terms, payment_method, notes, pickup_date, dropoff_date, target } = req.body;
      const tgt = target == null ? "ratescout" : target;
      if (tgt !== "ratescout" && tgt !== "loadboard") {
        await p.end();
        return res.status(400).json({ error: "target must be 'ratescout' or 'loadboard'" });
      }
      // Cancel any previous open posts for this lead (any target — only one active at a time)
      await p.query("UPDATE hv_load_posts SET status='cancelled' WHERE lead_id=$1 AND company_id=$2 AND status='active'", [req.params.id, cid]);
      const post = await p.query(
        "INSERT INTO hv_load_posts (lead_id,company_id,status,total_amount,payment_terms,payment_method,notes,pickup_date,dropoff_date,target) VALUES ($1,$2,'active',$3,$4,$5,$6,$7,$8,$9) RETURNING *",
        [req.params.id, cid, total_amount, payment_terms, payment_method, notes, pickup_date || null, dropoff_date || null, tgt]
      );
      await p.end();
      res.json(post.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get a lead's active RateScout post + bids
  app.get("/api/hv/leads/:id/post", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const post = await p.query("SELECT * FROM hv_load_posts WHERE lead_id=$1 AND company_id=$2 ORDER BY posted_at DESC LIMIT 1", [req.params.id, cid]);
      let bids: any[] = [];
      if (post.rows[0]) {
        const b = await p.query(`
          SELECT b.id, b.proposed_amount, b.original_amount, b.proposed_payment_terms, b.original_payment_terms,
            b.notes, b.status, b.bid_type, b.pickup_date, b.dropoff_date, b.created_at,
            cc.name as carrier_name, cc.mc_number, cc.dot_number, cc.email as carrier_email, cc.phone as carrier_phone
          FROM ct_load_bids b
          LEFT JOIN ct_companies cc ON cc.id = b.company_id
          WHERE b.load_post_id = $1
          ORDER BY b.created_at DESC`, [post.rows[0].id]);
        bids = b.rows;
      }
      await p.end();
      res.json({ load_post: post.rows[0] || null, bids });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Cancel a lead's active RateScout post
  app.post("/api/hv/leads/:id/post/cancel", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      await p.query("UPDATE hv_load_posts SET status='cancelled' WHERE lead_id=$1 AND company_id=$2 AND status='active'", [req.params.id, cid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Broker Settings ────────────────────────────────────────────────────────
  const DEFAULT_TC = `These Terms govern the agreement between the customer ("Customer") and the broker ("Broker") for transportation services.

1. SCOPE: Broker arranges transportation of the vehicle(s) listed above with a federally-authorized motor carrier. Broker is not the carrier.

2. PAYMENT: Customer agrees to pay the amounts and on the schedule shown on this order form. A credit card surcharge is applied where elected. Returned payments incur a $50 fee.

3. CANCELLATION: Cancellation after a carrier has been dispatched is subject to a dispatch fee equal to the deposit. No refunds on completed transports.

4. VEHICLE CONDITION: Customer agrees that the vehicle is in the condition disclosed at booking. Inoperable vehicles or oversize loads not disclosed may incur additional fees.

5. CARRIER LIABILITY: The motor carrier is liable for damage in transit per its FMCSA-filed cargo insurance. Broker assists with claims but is not the responsible party.

6. PICKUP/DELIVERY: Dates are estimates. Carrier will contact Customer 4–24 hours before pickup and delivery. Customer agrees that the contact persons listed are authorized to release/receive the vehicle.

7. ELECTRONIC SIGNATURE: Customer's electronic signature has the same legal effect as a handwritten signature.

By signing below, Customer acknowledges and agrees to all terms above.`;

  async function getOrCreateSettings(p: any, cid: number) {
    let r = await p.query("SELECT * FROM hv_broker_settings WHERE company_id=$1", [cid]);
    if (!r.rows.length) {
      const c = await p.query("SELECT name, mc AS mc_number, dot AS dot_number, address FROM hv_companies WHERE id=$1", [cid]);
      const co = c.rows[0] || {};
      r = await p.query(
        `INSERT INTO hv_broker_settings (company_id, brand_color, legal_name, mc_number, dot_number, phone, email, address_line, address_city, address_state, terms_and_conditions, cc_surcharge_pct, payment_methods, deposit_options, full_payment_options)
         VALUES ($1,'#FF6633',$2,$3,$4,$5,$6,$7,$8,$9,$10,3.5,$11,$12,$13) RETURNING *`,
        [cid, co.name || null, co.mc_number || null, co.dot_number || null, null, null, co.address || null, null, null,
         DEFAULT_TC,
         JSON.stringify(["zelle","wire","cashapp","credit_card"]),
         JSON.stringify([{when:"order"},{when:"dispatch"},{when:"pickup"}]),
         JSON.stringify([{when:"order"},{when:"dispatch"},{when:"pickup"},{when:"delivery"}])]
      );
    }
    return r.rows[0];
  }

  app.get("/api/hv/settings", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const s = await getOrCreateSettings(p, req.session.hvCompanyId);
      await p.end();
      res.json(s);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/hv/settings", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      await getOrCreateSettings(p, cid);
      const fields = ["brand_color","logo_url","legal_name","mc_number","dot_number","phone","email","address_line","address_city","address_state","address_zip","terms_and_conditions","cc_surcharge_pct","payment_methods","deposit_options","full_payment_options"];
      const sets: string[] = [];
      const vals: any[] = [];
      let idx = 1;
      for (const f of fields) {
        if (req.body[f] !== undefined) {
          let v = req.body[f];
          if (["payment_methods","deposit_options","full_payment_options"].includes(f) && typeof v !== "string") v = JSON.stringify(v);
          sets.push(`${f}=$${idx}`); vals.push(v); idx++;
        }
      }
      if (!sets.length) { await p.end(); return res.json({ ok: true }); }
      sets.push(`updated_at=NOW()`);
      vals.push(cid);
      const r = await p.query(`UPDATE hv_broker_settings SET ${sets.join(",")} WHERE company_id=$${idx} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Booking Links ──────────────────────────────────────────────────────────
  app.post("/api/hv/leads/:id/booking-link", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { sent_via, recipient_email, recipient_phone } = req.body || {};
      const leadR = await p.query("SELECT id, name, email, phone, pickup_city, dropoff_city, total_price, ship_date FROM hv_leads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!leadR.rows.length) { await p.end(); return res.status(404).json({ error: "Lead not found" }); }
      const lead = leadR.rows[0];
      const settings = await getOrCreateSettings(p, cid);
      const token = (await import("crypto")).randomBytes(20).toString("base64url");
      const expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
      const linkR = await p.query(
        `INSERT INTO hv_booking_links (company_id, lead_id, token, sent_via, recipient_email, recipient_phone, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [cid, lead.id, token, sent_via || null, recipient_email || lead.email || null, recipient_phone || lead.phone || null, expires]
      );
      const proto = req.headers["x-forwarded-proto"] || (req.secure ? "https" : "http");
      const host = req.headers["x-forwarded-host"] || req.headers.host;
      const url = `${proto}://${host}/booking/${token}`;

      let emailStatus: string | null = null;
      let smsStatus: string | null = null;

      if (sent_via === "email" && (recipient_email || lead.email)) {
        const to = recipient_email || lead.email;
        const ZK = process.env.ZEPTO_MAIL_API_KEY || "";
        if (ZK) {
          try {
            const r = await fetch("https://api.zeptomail.ca/v1.1/email", {
              method: "POST",
              headers: { "Authorization": ZK.startsWith("Zoho-enczapikey ") ? ZK : `Zoho-enczapikey ${ZK}`, "Content-Type": "application/json" },
              body: JSON.stringify({
                from: { address: settings.email || "noreply@haul.vin", name: settings.legal_name || "Booking" },
                to: [{ email_address: { address: to, name: lead.name || "Customer" } }],
                subject: `Confirm your shipment ${lead.pickup_city || ""} → ${lead.dropoff_city || ""}`,
                htmlbody: `<p>Hi ${lead.name || ""},</p><p>Please complete your booking using the secure link below:</p><p><a href="${url}" style="background:${settings.brand_color || "#FF6633"};color:#fff;padding:12px 20px;text-decoration:none;border-radius:8px;display:inline-block;font-weight:bold">Complete Booking</a></p><p>Or copy this link: ${url}</p><p>Thank you,<br/>${settings.legal_name || "Your transport team"}</p>`,
              }),
            });
            emailStatus = r.ok ? "sent" : "failed";
          } catch { emailStatus = "failed"; }
        } else { emailStatus = "no_api_key"; }
      }
      if (sent_via === "sms" && (recipient_phone || lead.phone)) {
        smsStatus = "queued";
      }
      await p.query("INSERT INTO hv_lead_activities (lead_id, activity_type, description, created_by) VALUES ($1,'booking_link_sent',$2,$3)",
        [lead.id, `Booking link sent via ${sent_via || "copy"} to ${recipient_email || recipient_phone || "clipboard"}`, req.session.hvUserName || "Broker"]).catch(() => {});
      await p.end();
      res.json({ ...linkR.rows[0], url, emailStatus, smsStatus });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Public Booking Endpoints (no auth, token-based) ───────────────────────
  app.get("/api/hv/booking/:token", async (req: any, res: any) => {
    try {
      const p = hvPool();
      const linkR = await p.query("SELECT * FROM hv_booking_links WHERE token=$1", [req.params.token]);
      if (!linkR.rows.length) { await p.end(); return res.status(404).json({ error: "Invalid or expired link" }); }
      const link = linkR.rows[0];
      if (link.expires_at && new Date(link.expires_at) < new Date()) { await p.end(); return res.status(410).json({ error: "Link expired" }); }
      const leadR = await p.query("SELECT l.*, u.name as agent_name FROM hv_leads l LEFT JOIN hv_users u ON u.id=l.assigned_to WHERE l.id=$1", [link.lead_id]);
      if (!leadR.rows.length) { await p.end(); return res.status(404).json({ error: "Lead not found" }); }
      const lead = leadR.rows[0];
      const vehicles = await p.query("SELECT * FROM hv_lead_vehicles WHERE lead_id=$1 ORDER BY id ASC", [lead.id]);
      const settings = await getOrCreateSettings(p, link.company_id);
      await p.query("UPDATE hv_booking_links SET viewed_count=viewed_count+1, viewed_at=COALESCE(viewed_at,NOW()) WHERE id=$1", [link.id]);
      await p.end();
      const parseJson = (s: any, d: any) => { try { return s ? JSON.parse(s) : d; } catch { return d; } };
      res.json({
        token: link.token,
        completed: !!link.completed_at,
        lead: {
          id: lead.id, name: lead.name, email: lead.email, phone: lead.phone,
          pickup_address: lead.pickup_address, pickup_city: lead.pickup_city, pickup_state: lead.pickup_state, pickup_zip: lead.pickup_zip,
          dropoff_address: lead.dropoff_address, dropoff_city: lead.dropoff_city, dropoff_state: lead.dropoff_state, dropoff_zip: lead.dropoff_zip,
          ship_date: lead.ship_date, total_price: lead.total_price, transport_type: lead.transport_type,
          agent_name: lead.agent_name,
          insurance_added: !!lead.insurance_added,
          insurance_sold_amount: lead.insurance_sold_amount,
        },
        vehicles: vehicles.rows,
        settings: {
          brand_color: settings.brand_color, logo_url: settings.logo_url, legal_name: settings.legal_name,
          mc_number: settings.mc_number, dot_number: settings.dot_number, phone: settings.phone, email: settings.email,
          address_line: settings.address_line, address_city: settings.address_city, address_state: settings.address_state, address_zip: settings.address_zip,
          terms_and_conditions: settings.terms_and_conditions, cc_surcharge_pct: parseFloat(settings.cc_surcharge_pct || "0"),
          payment_methods: parseJson(settings.payment_methods, ["zelle","wire","cashapp","credit_card"]),
          deposit_options: parseJson(settings.deposit_options, [{when:"order"}]),
          full_payment_options: parseJson(settings.full_payment_options, [{when:"order"}]),
        },
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hv/booking/:token/submit", async (req: any, res: any) => {
    try {
      const p = hvPool();
      const linkR = await p.query("SELECT * FROM hv_booking_links WHERE token=$1", [req.params.token]);
      if (!linkR.rows.length) { await p.end(); return res.status(404).json({ error: "Invalid link" }); }
      const link = linkR.rows[0];
      if (link.completed_at) { await p.end(); return res.status(409).json({ error: "Booking already submitted" }); }
      if (link.expires_at && new Date(link.expires_at) < new Date()) { await p.end(); return res.status(410).json({ error: "Booking link expired" }); }
      const { vehicles, pickup, dropoff, payment, signature, ship_date } = req.body || {};
      if (!signature?.dataUrl || !signature?.typed) { await p.end(); return res.status(400).json({ error: "Signature required" }); }
      if (!pickup?.address || !pickup?.contact_name || !pickup?.contact_phone) { await p.end(); return res.status(400).json({ error: "Pickup details required" }); }
      if (!dropoff?.address || !dropoff?.contact_name || !dropoff?.contact_phone) { await p.end(); return res.status(400).json({ error: "Drop-off details required" }); }
      if (!payment?.type || !payment?.when || !payment?.method) { await p.end(); return res.status(400).json({ error: "Payment details required" }); }

      // Atomic claim — guards against concurrent duplicate submissions
      const claim = await p.query("UPDATE hv_booking_links SET completed_at=NOW() WHERE id=$1 AND completed_at IS NULL RETURNING id", [link.id]);
      if (!claim.rows.length) { await p.end(); return res.status(409).json({ error: "Booking already submitted" }); }

      const ip = (req.headers["x-forwarded-for"] as string)?.split(",")[0]?.trim() || req.socket?.remoteAddress || "";

      // Update lead with booking data
      await p.query(
        `UPDATE hv_leads SET
          pickup_address=$1, pickup_contact_name=$2, pickup_contact_phone=$3,
          dropoff_address=$4, dropoff_contact_name=$5, dropoff_contact_phone=$6,
          ship_date=COALESCE($7,ship_date),
          payment_terms=$8, signature_data=$9, signature_ip=$10, signed_at=NOW(),
          card_last4=$11, kanban_status='booked', status='booked',
          converted_at=NOW(), updated_at=NOW()
         WHERE id=$12`,
        [pickup.address, pickup.contact_name, pickup.contact_phone,
         dropoff.address, dropoff.contact_name, dropoff.contact_phone,
         ship_date || null,
         JSON.stringify(payment), signature.dataUrl, ip,
         payment.card_last4 || null,
         link.lead_id]
      );

      // Update VIN per vehicle
      if (Array.isArray(vehicles)) {
        for (const v of vehicles) {
          if (v?.id && v?.vin !== undefined) {
            await p.query("UPDATE hv_lead_vehicles SET vin=$1 WHERE id=$2 AND lead_id=$3", [v.vin || null, v.id, link.lead_id]);
          }
        }
      }

      // Convert lead → order
      const leadR = await p.query("SELECT * FROM hv_leads WHERE id=$1", [link.lead_id]);
      const lead = leadR.rows[0];
      const seq = await p.query("INSERT INTO hv_quote_sequence (company_id, year) VALUES ($1, EXTRACT(YEAR FROM NOW())::int) ON CONFLICT (company_id, year) DO UPDATE SET seq = hv_quote_sequence.seq + 1 RETURNING seq", [link.company_id]).catch(() => null);
      const orderNumber = `O-${Date.now().toString().slice(-6)}`;
      const orderR = await p.query(
        `INSERT INTO hv_orders (company_id, quote_id, customer_name, customer_email, customer_phone,
          pickup_address, pickup_city, pickup_state, pickup_zip,
          dropoff_address, dropoff_city, dropoff_state, dropoff_zip,
          ship_date, status, total_price, broker_fee, carrier_cost, assigned_to, payment_type, source, lead_id,
          insurance_added, insurance_quote_amount, insurance_sold_amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'new',$15,$16,$17,$18,$19,'booking_form',$20,$21,$22,$23) RETURNING *`,
        [link.company_id, lead.quote_id || orderNumber, lead.name, lead.email, lead.phone,
         pickup.address, lead.pickup_city, lead.pickup_state, lead.pickup_zip,
         dropoff.address, lead.dropoff_city, lead.dropoff_state, lead.dropoff_zip,
         ship_date || lead.ship_date, lead.total_price, lead.broker_fee, lead.carrier_cost, lead.assigned_to, payment.method, lead.id,
         !!lead.insurance_added, lead.insurance_quote_amount, lead.insurance_sold_amount]
      ).catch(async (e: any) => {
        const r2 = await p.query(
          `INSERT INTO hv_orders (company_id, quote_id, customer_name, customer_email, customer_phone, status, total_price, lead_id,
             insurance_added, insurance_quote_amount, insurance_sold_amount)
           VALUES ($1,$2,$3,$4,$5,'new',$6,$7,$8,$9,$10) RETURNING *`,
          [link.company_id, lead.quote_id || orderNumber, lead.name, lead.email, lead.phone, lead.total_price, lead.id,
           !!lead.insurance_added, lead.insurance_quote_amount, lead.insurance_sold_amount]
        );
        return r2;
      });

      // completed_at already claimed atomically above; just record the activity
      await p.query("INSERT INTO hv_lead_activities (lead_id, activity_type, description, created_by) VALUES ($1,'booking_completed',$2,'Customer')",
        [link.lead_id, `Customer signed booking form. Order ${orderR?.rows?.[0]?.quote_id || orderNumber} created.`]).catch(() => {});

      await p.end();
      res.json({ ok: true, order_id: orderR?.rows?.[0]?.id, quote_id: orderR?.rows?.[0]?.quote_id });
    } catch (err: any) { console.error("[booking submit]", err); res.status(500).json({ error: err.message }); }
  });

  // PDF download for completed booking
  app.get("/api/hv/booking/:token/pdf", async (req: any, res: any) => {
    try {
      const p = hvPool();
      const linkR = await p.query("SELECT * FROM hv_booking_links WHERE token=$1", [req.params.token]);
      if (!linkR.rows.length) { await p.end(); return res.status(404).end(); }
      const link = linkR.rows[0];
      if (!link.completed_at) { await p.end(); return res.status(403).end(); }
      const leadR = await p.query("SELECT l.*, u.name as agent_name FROM hv_leads l LEFT JOIN hv_users u ON u.id=l.assigned_to WHERE l.id=$1", [link.lead_id]);
      const vehicles = await p.query("SELECT * FROM hv_lead_vehicles WHERE lead_id=$1 ORDER BY id ASC", [link.lead_id]);
      const settings = await getOrCreateSettings(p, link.company_id);
      const lead = leadR.rows[0];
      await p.end();
      if (!lead) return res.status(404).end();

      const PDFDocument = (await import("pdfkit")).default;
      const doc = new PDFDocument({ size: "LETTER", margin: 50 });
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="booking-${lead.id}.pdf"`);
      doc.pipe(res);

      const brand = settings.brand_color || "#FF6633";
      doc.fontSize(20).fillColor(brand).text(settings.legal_name || "Order Confirmation", { align: "left" });
      doc.fontSize(9).fillColor("#555").text(`MC# ${settings.mc_number || "—"}  ·  DOT# ${settings.dot_number || "—"}  ·  ${settings.phone || ""}  ·  ${settings.email || ""}`);
      if (settings.address_line) doc.text(`${settings.address_line}, ${settings.address_city || ""} ${settings.address_state || ""} ${settings.address_zip || ""}`);
      doc.moveDown();
      doc.fontSize(14).fillColor("#000").text(`Order Confirmation`, { underline: false });
      doc.fontSize(10).fillColor("#555").text(`Customer: ${lead.name || ""}   Phone: ${lead.phone || ""}   Email: ${lead.email || ""}`);
      doc.text(`Lane: ${lead.pickup_city || ""}, ${lead.pickup_state || ""} → ${lead.dropoff_city || ""}, ${lead.dropoff_state || ""}`);
      doc.text(`Ship Date: ${lead.ship_date ? new Date(lead.ship_date).toLocaleDateString() : "TBD"}`);
      const transportTotal = parseFloat(lead.total_price || 0);
      const insuranceLine = lead.insurance_added ? parseFloat(lead.insurance_sold_amount || 0) : 0;
      doc.text(`Quoted Total: $${(transportTotal + insuranceLine).toFixed(2)}${insuranceLine > 0 ? `  (transport $${transportTotal.toFixed(2)} + insurance $${insuranceLine.toFixed(2)})` : ""}`);
      doc.moveDown();
      // Insurance line + Powered by Tint badge
      if (lead.insurance_added) {
        const fs = await import("fs"); const path = await import("path");
        const tintLogo = path.default.join(process.cwd(), "client", "public", "tint-logo.png");
        const yStart = doc.y;
        // Yellow background card behind logo (so dark logo is visible against any backdrop)
        doc.save();
        doc.rect(50, yStart, 510, 38).fill("#FFF59D");
        doc.fillColor("#000").fontSize(11).text("Cargo Insurance Coverage", 60, yStart + 6);
        doc.fontSize(10).fillColor("#333").text(`Premium: $${insuranceLine.toFixed(2)}`, 60, yStart + 22);
        if (fs.default.existsSync(tintLogo)) {
          try { doc.image(tintLogo, 460, yStart + 8, { width: 90 }); } catch {}
        } else {
          doc.fontSize(8).fillColor("#666").text("Powered by Tint", 460, yStart + 18);
        }
        doc.restore();
        doc.y = yStart + 44;
        doc.moveDown(0.5);
      }
      doc.fontSize(12).fillColor(brand).text("Vehicles");
      doc.fontSize(10).fillColor("#000");
      vehicles.rows.forEach((v: any, i: number) => {
        doc.text(`  ${i+1}. ${v.year || ""} ${v.make || ""} ${v.model || ""}  VIN: ${v.vin || "—"}  ${v.operable === false ? "(Inoperable)" : ""}`);
      });
      doc.moveDown();
      doc.fontSize(12).fillColor(brand).text("Pick-Up");
      doc.fontSize(10).fillColor("#000").text(`${lead.pickup_address || ""}, ${lead.pickup_city || ""} ${lead.pickup_state || ""} ${lead.pickup_zip || ""}`);
      doc.text(`Contact: ${lead.pickup_contact_name || ""}  ${lead.pickup_contact_phone || ""}`);
      doc.moveDown();
      doc.fontSize(12).fillColor(brand).text("Drop-Off");
      doc.fontSize(10).fillColor("#000").text(`${lead.dropoff_address || ""}, ${lead.dropoff_city || ""} ${lead.dropoff_state || ""} ${lead.dropoff_zip || ""}`);
      doc.text(`Contact: ${lead.dropoff_contact_name || ""}  ${lead.dropoff_contact_phone || ""}`);
      doc.moveDown();
      let payT: any = {};
      try { payT = lead.payment_terms ? JSON.parse(lead.payment_terms) : {}; } catch {}
      doc.fontSize(12).fillColor(brand).text("Payment Terms");
      doc.fontSize(10).fillColor("#000").text(`Type: ${payT.type === "deposit" ? `Deposit $${payT.amount || ""} on ${payT.when}` : `Full payment on ${payT.when}`}`);
      doc.text(`Method: ${payT.method || ""}${lead.card_last4 ? `  ·  Card ending ${lead.card_last4}` : ""}`);
      if (payT.surcharge) doc.text(`Card surcharge: $${parseFloat(payT.surcharge).toFixed(2)}`);
      doc.moveDown();
      doc.fontSize(12).fillColor(brand).text("Terms & Conditions");
      doc.fontSize(8).fillColor("#333").text(settings.terms_and_conditions || "", { align: "left", lineGap: 1 });
      doc.moveDown();
      doc.fontSize(10).fillColor("#000").text(`Signed by: ${lead.name}`);
      doc.text(`Signed at: ${lead.signed_at ? new Date(lead.signed_at).toLocaleString() : ""}`);
      doc.text(`IP Address: ${lead.signature_ip || ""}`);
      if (lead.signature_data && lead.signature_data.startsWith("data:image")) {
        try {
          const b64 = lead.signature_data.split(",")[1];
          const buf = Buffer.from(b64, "base64");
          doc.image(buf, { width: 200 });
        } catch {}
      }
      doc.end();
    } catch (err: any) { console.error("[booking pdf]", err); res.status(500).end(); }
  });

  // List orders
  app.get("/api/hv/orders", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const status = req.query.status as string;
      const search = req.query.search as string;
      let q = `SELECT o.*, u.name as assignee_name,
        (SELECT COUNT(*) FROM hv_order_vehicles WHERE order_id=o.id) as vehicle_count
        FROM hv_orders o LEFT JOIN hv_users u ON o.assigned_to::text = u.id::text
        WHERE o.company_id=$1`;
      const vals: any[] = [cid];
      if (status) { q += ` AND o.status=$${vals.length+1}`; vals.push(status); }
      if (search) { q += ` AND (o.quote_id ILIKE $${vals.length+1} OR o.customer_name ILIKE $${vals.length+1} OR o.customer_phone ILIKE $${vals.length+1})`; vals.push(`%${search}%`); }
      q += " ORDER BY o.created_at DESC LIMIT 200";
      const r = await p.query(q, vals);
      // Auto-mark all currently unviewed orders as viewed for this company
      // (drives the orders nav badge to clear when broker visits the list)
      await p.query("UPDATE hv_orders SET viewed_at=NOW() WHERE company_id=$1 AND viewed_at IS NULL", [cid]).catch(() => {});
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Search orders by quote_id (for load board new posting form)
  app.get("/api/hv/orders/search", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const q = String(req.query.q || "").trim();
      if (!q) { await p.end(); return res.json([]); }
      const r = await p.query(
        `SELECT o.*, u.name as assignee_name,
          (SELECT COUNT(*) FROM hv_order_vehicles WHERE order_id=o.id)::int as vehicle_count
         FROM hv_orders o LEFT JOIN hv_users u ON o.assigned_to::text=u.id::text
         WHERE o.company_id=$1 AND (o.quote_id ILIKE $2 OR o.customer_name ILIKE $2 OR o.customer_phone ILIKE $2)
         AND o.status NOT IN ('cancelled','dispatched') ORDER BY o.created_at DESC LIMIT 10`,
        [cid, `%${q}%`]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Load board data — every active load_post for this company.
  // We drive the list off lp.status='active' (the post's own state) rather than
  // the order's status, so an active load_post is never silently hidden when an
  // order's status drifts (manual edits, partial dispatch flows, etc.).
  app.get("/api/hv/loadboard", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT o.*,
          u.name as assignee_name,
          c.name as carrier_name, c.dot as carrier_dot, c.mc as carrier_mc,
          c.phone as carrier_phone, c.authority_status as carrier_authority,
          lp.id as lp_id, lp.total_amount, lp.payment_terms, lp.payment_method,
          lp.notes as lp_notes, lp.posted_at, lp.pickup_date as lp_pickup_date, lp.dropoff_date as lp_dropoff_date,
          lp.status as lp_status,
          (SELECT COUNT(*) FROM hv_order_vehicles WHERE order_id=o.id)::int as vehicle_count,
          EXTRACT(EPOCH FROM (NOW() - lp.posted_at))/86400 as days_posted,
          (SELECT year FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1) as fv_year,
          (SELECT make FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1) as fv_make,
          (SELECT model FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1) as fv_model,
          (SELECT size FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1) as fv_type,
          (SELECT operable FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1) as fv_operable,
          (SELECT COUNT(*) FROM ct_load_bids WHERE load_post_id=lp.id)::int as ct_bid_count
        FROM hv_load_posts lp
        INNER JOIN hv_orders o ON lp.order_id = o.id AND o.company_id = lp.company_id
        LEFT JOIN hv_users u ON o.assigned_to::text=u.id::text
        LEFT JOIN hv_carriers c ON o.carrier_id=c.id
        WHERE lp.company_id=$1
          AND lp.status='active'
          AND (lp.target IS NULL OR lp.target='loadboard')
          AND o.status NOT IN ('dispatched','delivered','cancelled')
        ORDER BY lp.posted_at DESC`, [cid]);
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // ── RateScout: anonymous market intel for LEAD-level posts (pre-conversion appraisal) ──
  app.get("/api/hv/ratescout", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT
          lp.id as lp_id, lp.total_amount, lp.payment_terms, lp.payment_method,
          lp.notes as lp_notes, lp.posted_at,
          lp.pickup_date as lp_pickup_date, lp.dropoff_date as lp_dropoff_date,
          lp.status as lp_status,
          EXTRACT(EPOCH FROM (NOW() - lp.posted_at))/86400 as days_posted,
          l.id as lead_id, l.quote_id, l.name as customer_name, l.phone as customer_phone,
          l.pickup_city, l.pickup_state, l.pickup_zip,
          l.dropoff_city, l.dropoff_state, l.dropoff_zip,
          l.ship_date, l.kanban_status, l.total_price as lead_total_price,
          (SELECT COUNT(*) FROM hv_lead_vehicles WHERE lead_id=l.id)::int as vehicle_count,
          (SELECT year  FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1) as fv_year,
          (SELECT make  FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1) as fv_make,
          (SELECT model FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1) as fv_model,
          (SELECT size  FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1) as fv_type,
          (SELECT operable FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1) as fv_operable,
          (SELECT COUNT(*) FROM ct_load_bids WHERE load_post_id=lp.id)::int as bid_count,
          (SELECT COUNT(*) FROM ct_load_bids WHERE load_post_id=lp.id AND status='pending')::int as pending_bid_count,
          (SELECT MIN(proposed_amount::numeric) FROM ct_load_bids WHERE load_post_id=lp.id AND status='pending') as bid_lo,
          (SELECT MAX(proposed_amount::numeric) FROM ct_load_bids WHERE load_post_id=lp.id AND status='pending') as bid_hi,
          (SELECT AVG(proposed_amount::numeric) FROM ct_load_bids WHERE load_post_id=lp.id AND status='pending') as bid_avg
        FROM hv_load_posts lp
        INNER JOIN hv_leads l ON l.id = lp.lead_id AND l.company_id = lp.company_id
        WHERE lp.company_id=$1 AND lp.target='ratescout' AND lp.status='active'
        ORDER BY lp.posted_at DESC`, [cid]);
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
    finally { await p.end(); }
  });

  // Get carrier bids for a specific load post (broker view)
  app.get("/api/hv/loadboard/:lpId/bids", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      // Verify this load post belongs to the broker's company
      const check = await p.query("SELECT id FROM hv_load_posts WHERE id=$1 AND company_id=$2", [req.params.lpId, cid]);
      if (!check.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const r = await p.query(`
        SELECT b.*, cc.name as carrier_name, cc.mc_number, cc.dot_number, cc.email as carrier_email, cc.phone as carrier_phone
        FROM ct_load_bids b
        LEFT JOIN ct_companies cc ON cc.id = b.company_id
        WHERE b.load_post_id = $1
        ORDER BY b.created_at DESC
      `, [req.params.lpId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Accept or reject a carrier bid (broker action)
  app.put("/api/hv/loadboard/bids/:bidId", hvAuth, async (req: any, res: any) => {
    try {
      const { status } = req.body; // 'accepted' or 'rejected'
      if (!["accepted", "rejected"].includes(status)) return res.status(400).json({ error: "Invalid status" });
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      // Verify the bid belongs to a load post owned by this broker
      const check = await p.query(`
        SELECT b.*, lp.id as lp_id, lp.order_id, lp.lead_id, lp.total_amount, lp.payment_terms, lp.payment_method,
          COALESCE(o.pickup_city, l.pickup_city) as pickup_city,
          COALESCE(o.pickup_state, l.pickup_state) as pickup_state,
          COALESCE(o.pickup_address, l.pickup_address) as pickup_address,
          COALESCE(o.dropoff_city, l.dropoff_city) as dropoff_city,
          COALESCE(o.dropoff_state, l.dropoff_state) as dropoff_state,
          COALESCE(o.dropoff_address, l.dropoff_address) as dropoff_address,
          COALESCE(o.ship_date, l.ship_date) as ship_date,
          COALESCE(o.order_number, 'L-' || l.id::text) as order_number,
          COALESCE(
            (SELECT CONCAT(year,' ',make,' ',model) FROM hv_order_vehicles WHERE order_id=o.id LIMIT 1),
            (SELECT CONCAT(year,' ',make,' ',model) FROM hv_lead_vehicles WHERE lead_id=l.id LIMIT 1)
          ) as vehicle_info,
          COALESCE(
            (SELECT vin FROM hv_order_vehicles WHERE order_id=o.id LIMIT 1),
            (SELECT vin FROM hv_lead_vehicles WHERE lead_id=l.id LIMIT 1)
          ) as vehicle_vin,
          COALESCE(
            (SELECT year FROM hv_order_vehicles WHERE order_id=o.id LIMIT 1),
            (SELECT year FROM hv_lead_vehicles WHERE lead_id=l.id LIMIT 1)
          ) as vehicle_year,
          COALESCE(
            (SELECT make FROM hv_order_vehicles WHERE order_id=o.id LIMIT 1),
            (SELECT make FROM hv_lead_vehicles WHERE lead_id=l.id LIMIT 1)
          ) as vehicle_make,
          COALESCE(
            (SELECT model FROM hv_order_vehicles WHERE order_id=o.id LIMIT 1),
            (SELECT model FROM hv_lead_vehicles WHERE lead_id=l.id LIMIT 1)
          ) as vehicle_model,
          hc.name as broker_company
        FROM ct_load_bids b
        JOIN hv_load_posts lp ON lp.id = b.load_post_id
        LEFT JOIN hv_orders o ON o.id = lp.order_id
        LEFT JOIN hv_leads l ON l.id = lp.lead_id
        LEFT JOIN hv_companies hc ON hc.id = lp.company_id
        WHERE b.id=$1 AND lp.company_id=$2`, [req.params.bidId, cid]);
      if (!check.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const bid = check.rows[0];
      await p.query("UPDATE ct_load_bids SET status=$1 WHERE id=$2", [status, req.params.bidId]);
      if (status === 'accepted') {
        // Mark load post as booked
        await p.query("UPDATE hv_load_posts SET status='booked' WHERE id=$1", [bid.lp_id]);
        // Only create ct_won_loads when there's an order; lead-side accept defers booking until lead is converted
        if (bid.order_id) {
          const existing = await p.query("SELECT id FROM ct_won_loads WHERE source_load_id=$1 AND company_id=$2", [bid.lp_id, bid.company_id]);
          if (!existing.rows.length) {
            await p.query(`INSERT INTO ct_won_loads
              (company_id, source_load_id, load_source, broker_name,
               origin_city, origin_state, origin_address, dest_city, dest_state, dest_address,
               vehicle_year, vehicle_make, vehicle_model, vehicle_vin,
               amount, payment_terms, status, external_load_id)
              VALUES ($1,$2,'loadboard',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending',$16)`,
              [bid.company_id, bid.lp_id,
               bid.broker_company||null,
               bid.pickup_city||null, bid.pickup_state||null, bid.pickup_address||null,
               bid.dropoff_city||null, bid.dropoff_state||null, bid.dropoff_address||null,
               bid.vehicle_year||null, bid.vehicle_make||null, bid.vehicle_model||null, bid.vehicle_vin||null,
               bid.proposed_amount || bid.total_amount, bid.proposed_payment_terms || bid.payment_terms,
               bid.order_number||null]);
          }
        }
      }
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Dispatch screen — all dispatched orders
  app.get("/api/hv/dispatch", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT o.*,
          u.name as assignee_name,
          c.name as carrier_name, c.dot as carrier_dot, c.mc as carrier_mc,
          c.phone as carrier_phone, c.authority_status as carrier_authority,
          lp.posted_at,
          (SELECT COUNT(*) FROM hv_order_vehicles WHERE order_id=o.id)::int as vehicle_count
        FROM hv_orders o
        LEFT JOIN hv_users u ON o.assigned_to::text=u.id::text
        LEFT JOIN hv_carriers c ON o.carrier_id=c.id
        LEFT JOIN hv_load_posts lp ON o.load_post_id=lp.id
        WHERE o.company_id=$1 AND o.status='dispatched'
        ORDER BY o.dispatched_at DESC`, [cid]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Mark order picked up
  app.put("/api/hv/orders/:id/pickup", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      await p.query("UPDATE hv_orders SET picked_up_at=NOW(), updated_at=NOW() WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Mark order delivered
  app.put("/api/hv/orders/:id/deliver", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      await p.query("UPDATE hv_orders SET delivered_at=NOW(), updated_at=NOW() WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get order detail
  app.get("/api/hv/orders/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const order = await p.query(`
        SELECT o.*, u.name as assignee_name,
          c.name as carrier_name, c.dot as carrier_dot, c.mc as carrier_mc, c.phone as carrier_phone,
          c.address as carrier_address, c.authority_status as carrier_authority
        FROM hv_orders o
        LEFT JOIN hv_users u ON o.assigned_to::text = u.id::text
        LEFT JOIN hv_carriers c ON o.carrier_id = c.id
        WHERE o.id=$1 AND o.company_id=$2`, [req.params.id, cid]);
      if (!order.rows.length) { await p.end(); return res.status(404).json({ error: "Order not found" }); }
      if (!order.rows[0].viewed_at) {
        await p.query("UPDATE hv_orders SET viewed_at=NOW() WHERE id=$1 AND viewed_at IS NULL", [req.params.id]).catch(() => {});
      }
      const vehicles = await p.query("SELECT * FROM hv_order_vehicles WHERE order_id=$1", [req.params.id]);
      const post = await p.query("SELECT * FROM hv_load_posts WHERE order_id=$1 ORDER BY posted_at DESC LIMIT 1", [req.params.id]);
      let bids: any[] = [];
      if (post.rows[0]) {
        const b = await p.query(`
          SELECT b.id, b.proposed_amount, b.original_amount, b.proposed_payment_terms, b.original_payment_terms,
            b.notes, b.status, b.bid_type, b.pickup_date, b.dropoff_date, b.created_at,
            cc.name as carrier_name, cc.mc_number, cc.dot_number, cc.email as carrier_email, cc.phone as carrier_phone
          FROM ct_load_bids b
          LEFT JOIN ct_companies cc ON cc.id = b.company_id
          WHERE b.load_post_id = $1
          ORDER BY b.created_at DESC`, [post.rows[0].id]);
        bids = b.rows;
      }
      await p.end();
      res.json({ ...order.rows[0], vehicles: vehicles.rows, load_post: post.rows[0] || null, bids });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Update order
  app.put("/api/hv/orders/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const fields = ["status","customer_name","customer_email","customer_phone","pickup_address","pickup_city","pickup_state","pickup_zip","dropoff_address","dropoff_city","dropoff_state","dropoff_zip","ship_date","pickup_date","dropoff_date","carrier_cost","broker_fee","total_price","payment_type","payment_data","order_payments","assigned_to","notes","signature_data","signature_ip","signed_at","contract_url","source"];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const f of fields) { if (req.body[f] !== undefined) { sets.push(`${f}=$${idx}`); vals.push(req.body[f]); idx++; } }
      if (!sets.length) { await p.end(); return res.json({ ok: true }); }
      sets.push(`updated_at=NOW()`);
      vals.push(req.params.id, cid);
      const r = await p.query(`UPDATE hv_orders SET ${sets.join(",")} WHERE id=$${idx} AND company_id=$${idx+1} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Post order to load board
  app.post("/api/hv/orders/:id/post", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { total_amount, payment_terms, payment_method, notes, pickup_date, dropoff_date } = req.body;
      // Deactivate previous posts
      await p.query("UPDATE hv_load_posts SET status='cancelled' WHERE order_id=$1 AND company_id=$2", [req.params.id, cid]);
      const post = await p.query(
        "INSERT INTO hv_load_posts (order_id,company_id,status,total_amount,payment_terms,payment_method,notes,pickup_date,dropoff_date,target) VALUES ($1,$2,'active',$3,$4,$5,$6,$7,$8,'loadboard') RETURNING *",
        [req.params.id, cid, total_amount, payment_terms, payment_method, notes, pickup_date || null, dropoff_date || null]
      );
      await p.query("UPDATE hv_orders SET status='posted', load_post_id=$1, pickup_date=$2, dropoff_date=$3, updated_at=NOW() WHERE id=$4 AND company_id=$5",
        [post.rows[0].id, pickup_date || null, dropoff_date || null, req.params.id, cid]);
      await p.end();
      res.json(post.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Dispatch order (assign carrier)
  app.put("/api/hv/orders/:id/dispatch", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { dot, mc, carrier_name, carrier_address, carrier_phone, authority_status, save_carrier,
              carrier_payment_amount, carrier_payment_terms, carrier_payment_method,
              pickup_date, dropoff_date } = req.body;
      let carrierId: number | null = null;
      if (save_carrier) {
        const existing = await p.query("SELECT id FROM hv_carriers WHERE company_id=$1 AND dot=$2", [cid, dot]);
        if (existing.rows.length) {
          await p.query("UPDATE hv_carriers SET name=$1,mc=$2,address=$3,phone=$4,authority_status=$5 WHERE id=$6",
            [carrier_name, mc, carrier_address, carrier_phone, authority_status, existing.rows[0].id]);
          carrierId = existing.rows[0].id;
        } else {
          const c = await p.query("INSERT INTO hv_carriers (company_id,dot,mc,name,address,phone,authority_status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
            [cid, dot, mc, carrier_name, carrier_address, carrier_phone, authority_status]);
          carrierId = c.rows[0].id;
        }
      }
      // Determine dispatch source: if order had a load_post, it's a loadboard dispatch
      const srcCheck = await p.query("SELECT load_post_id FROM hv_orders WHERE id=$1", [req.params.id]);
      const dsource = srcCheck.rows[0]?.load_post_id ? "loadboard" : "manual";
      await p.query(`UPDATE hv_orders SET status='dispatched', carrier_id=$1, carrier_payment_amount=$2,
        carrier_payment_terms=$3, carrier_payment_method=$4, pickup_date=$5, dropoff_date=$6,
        dispatch_source=$7, dispatched_at=NOW(), updated_at=NOW()
        WHERE id=$8 AND company_id=$9`,
        [carrierId, carrier_payment_amount, carrier_payment_terms, carrier_payment_method,
         pickup_date || null, dropoff_date || null, dsource, req.params.id, cid]);
      const r = await p.query("SELECT * FROM hv_orders WHERE id=$1", [req.params.id]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Attach carrier to order (without dispatching)
  app.put("/api/hv/orders/:id/attach-carrier", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { dot, mc, carrier_name, carrier_address, carrier_phone, authority_status, save_carrier } = req.body;
      let carrierId: number | null = null;
      if (save_carrier && dot) {
        const existing = await p.query("SELECT id FROM hv_carriers WHERE company_id=$1 AND dot=$2", [cid, dot]);
        if (existing.rows.length) {
          await p.query("UPDATE hv_carriers SET name=$1,mc=$2,address=$3,phone=$4,authority_status=$5 WHERE id=$6",
            [carrier_name, mc, carrier_address, carrier_phone, authority_status, existing.rows[0].id]);
          carrierId = existing.rows[0].id;
        } else {
          const c = await p.query("INSERT INTO hv_carriers (company_id,dot,mc,name,address,phone,authority_status) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
            [cid, dot, mc, carrier_name, carrier_address, carrier_phone, authority_status]);
          carrierId = c.rows[0].id;
        }
      }
      if (carrierId) {
        await p.query("UPDATE hv_orders SET carrier_id=$1, updated_at=NOW() WHERE id=$2 AND company_id=$3", [carrierId, req.params.id, cid]);
      }
      const r = await p.query(`SELECT o.*, c.name as carrier_name, c.dot as carrier_dot, c.mc as carrier_mc,
        c.phone as carrier_phone, c.address as carrier_address, c.authority_status as carrier_authority
        FROM hv_orders o LEFT JOIN hv_carriers c ON o.carrier_id=c.id WHERE o.id=$1`, [req.params.id]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ──────────── LEAD SOURCES ────────────

  // List lead sources
  app.get("/api/hv/lead-sources", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const r = await p.query(
        "SELECT * FROM hv_lead_sources WHERE company_id=$1 ORDER BY created_at DESC",
        [req.session.hvCompanyId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Create lead source
  app.post("/api/hv/lead-sources", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const { name, description } = req.body;
      if (!name) { await p.end(); return res.status(400).json({ error: "Name required" }); }
      const r = await p.query(
        "INSERT INTO hv_lead_sources (company_id, name, description) VALUES ($1,$2,$3) RETURNING *",
        [req.session.hvCompanyId, name.trim(), description?.trim() || null]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Toggle active
  app.put("/api/hv/lead-sources/:id/toggle", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const r = await p.query(
        "UPDATE hv_lead_sources SET active = NOT active WHERE id=$1 AND company_id=$2 RETURNING *",
        [req.params.id, req.session.hvCompanyId]
      );
      await p.end();
      if (!r.rows.length) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Delete lead source
  app.delete("/api/hv/lead-sources/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      await p.query("DELETE FROM hv_lead_sources WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ──────────── ROADSYNC PAY INTEGRATION ───────────────────────────────────────

  // List all orders with carrier payment / RoadSync data
  app.get("/api/hv/payments", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT o.id, o.quote_id, o.order_number, o.status, o.customer_name,
          o.pickup_city, o.pickup_state, o.dropoff_city, o.dropoff_state,
          o.total_price, o.carrier_payment_amount, o.carrier_payment_terms, o.carrier_payment_method,
          o.dispatched_at, o.picked_up_at, o.delivered_at, o.created_at,
          o.roadsync_payee_id, o.roadsync_load_id, o.roadsync_transaction_id,
          o.roadsync_payment_status, o.roadsync_payment_method, o.roadsync_payment_eta, o.roadsync_amount,
          c.name as carrier_name, c.mc as carrier_mc, c.dot as carrier_dot,
          c.phone as carrier_phone
        FROM hv_orders o
        LEFT JOIN hv_carriers c ON c.id = o.carrier_id
        WHERE o.company_id=$1 AND o.carrier_id IS NOT NULL
        ORDER BY o.created_at DESC`, [cid]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Payment stats summary
  app.get("/api/hv/payments/stats", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT
          COUNT(*) FILTER (WHERE roadsync_payment_status='SETTLED') as settled_count,
          COALESCE(SUM(roadsync_amount) FILTER (WHERE roadsync_payment_status='SETTLED'), 0) as settled_total,
          COUNT(*) FILTER (WHERE roadsync_payment_status='SCHEDULED') as scheduled_count,
          COALESCE(SUM(roadsync_amount) FILTER (WHERE roadsync_payment_status='SCHEDULED'), 0) as scheduled_total,
          COUNT(*) FILTER (WHERE roadsync_payment_status='PENDING') as pending_count,
          COALESCE(SUM(roadsync_amount) FILTER (WHERE roadsync_payment_status='PENDING'), 0) as pending_total,
          COUNT(*) FILTER (WHERE carrier_id IS NOT NULL AND roadsync_payment_status IS NULL) as not_initiated_count,
          COALESCE(SUM(carrier_payment_amount) FILTER (WHERE carrier_id IS NOT NULL AND roadsync_payment_status IS NULL), 0) as not_initiated_total
        FROM hv_orders WHERE company_id=$1`, [cid]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Initiate or update RoadSync payment for an order
  app.post("/api/hv/orders/:id/roadsync/initiate", hvAuth, async (req: any, res: any) => {
    try {
      const { payment_method, schedule_date, amount } = req.body;
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const check = await p.query("SELECT * FROM hv_orders WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!check.rows.length) { await p.end(); return res.status(404).json({ error: "Order not found" }); }
      const order = check.rows[0];

      // Mock RoadSync API call — generate realistic IDs
      const rsPayeeId = order.roadsync_payee_id || `RS-PAY-${Math.floor(100000 + Math.random() * 900000)}`;
      const rsLoadId = order.roadsync_load_id || `RS-LOAD-${Math.floor(100000 + Math.random() * 900000)}`;
      const rsTxnId = `RS-TXN-${Math.floor(100000 + Math.random() * 900000)}`;
      const eta = schedule_date ? new Date(schedule_date) : (() => { const d = new Date(); d.setDate(d.getDate() + (payment_method === 'ACH_SAME_DAY' ? 1 : payment_method === 'ACH_NEXT_DAY' ? 2 : payment_method === 'PAPER_CHECK' ? 7 : 3)); return d; })();
      const pmt = Number(amount) || Number(order.carrier_payment_amount) || 0;
      const status = schedule_date && new Date(schedule_date) > new Date() ? 'SCHEDULED' : 'PENDING';

      await p.query(`UPDATE hv_orders SET
        roadsync_payee_id=$1, roadsync_load_id=$2, roadsync_transaction_id=$3,
        roadsync_payment_status=$4, roadsync_payment_method=$5, roadsync_payment_eta=$6,
        roadsync_amount=$7, updated_at=NOW()
        WHERE id=$8 AND company_id=$9`,
        [rsPayeeId, rsLoadId, rsTxnId, status, payment_method, eta, pmt, req.params.id, cid]);
      await p.end();
      res.json({ ok: true, roadsync_transaction_id: rsTxnId, status, eta });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Mock RoadSync directory search
  app.get("/api/hv/roadsync/directory", hvAuth, async (req: any, res: any) => {
    const { query } = req.query as any;
    if (!query || String(query).length < 2) return res.json([]);
    // Return mock results from carrier DB
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(`SELECT id, name, mc, dot, phone, city, state FROM hv_carriers WHERE company_id=$1 AND (name ILIKE $2 OR mc ILIKE $2 OR dot ILIKE $2) LIMIT 8`, [cid, `%${query}%`]);
      await p.end();
      const carriers = r.rows.map((c: any) => ({ id: c.id, payee_name: c.name, mc_number: c.mc, dot_number: c.dot, phone_number: c.phone, address_city: c.city, address_state: c.state, is_verified: true, available_payment_types: ["ACH_NEXT_DAY","ACH_SAME_DAY","PAPER_CHECK"] }));
      // Pad with mock RoadSync-style results if fewer than 3
      const mockExtra = [
        { id: 99901, payee_name: "Horizon Auto Logistics LLC", mc_number: "MC-901234", dot_number: "8901234", phone_number: "9045678901", address_city: "Atlanta", address_state: "GA", is_verified: true, available_payment_types: ["ACH_NEXT_DAY","RTP"] },
        { id: 99902, payee_name: "Blue Ridge Vehicle Haulers", mc_number: "MC-012345", dot_number: "9012345", phone_number: "8045678902", address_city: "Charlotte", address_state: "NC", is_verified: false, available_payment_types: ["ACH","PAPER_CHECK"] },
        { id: 99903, payee_name: "Express Auto Delivery Inc", mc_number: "MC-123450", dot_number: "1234560", phone_number: "7045678903", address_city: "Dallas", address_state: "TX", is_verified: true, available_payment_types: ["ACH_SAME_DAY","ACH_NEXT_DAY"] },
      ].filter(m => m.payee_name.toLowerCase().includes(String(query).toLowerCase()) || m.mc_number.toLowerCase().includes(String(query).toLowerCase()));
      res.json([...carriers, ...mockExtra].slice(0, 8));
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ──────────── INBOUND LEAD ENDPOINT (public — AuthKey authenticated) ────────────
  app.post("/api/hv/inbound", async (req: any, res: any) => {
    try {
      const payload = req.body;
      const { AuthKey, first_name, last_name, email, phone, ship_date, transport_type,
              origin_city, origin_state, origin_postal_code, origin_country,
              destination_city, destination_state, destination_postal_code, destination_country,
              comment_from_shipper, Vehicles } = payload;

      if (!AuthKey) return res.status(401).json({ error: "AuthKey is required" });

      const p = hvPool();

      // Find lead source
      const srcResult = await p.query(
        "SELECT * FROM hv_lead_sources WHERE auth_key=$1 AND active=TRUE",
        [AuthKey]
      );
      if (!srcResult.rows.length) {
        await p.end();
        return res.status(401).json({ error: "Invalid or inactive AuthKey" });
      }
      const src = srcResult.rows[0];
      const cid = src.company_id;

      // Validate required fields
      const errors: string[] = [];
      if (!first_name) errors.push("first_name is required");
      if (!email) errors.push("email is required");
      if (!phone) errors.push("phone is required");
      if (!ship_date) errors.push("ship_date is required");
      if (!origin_postal_code) errors.push("origin_postal_code is required");
      if (!destination_postal_code) errors.push("destination_postal_code is required");
      if (!Vehicles?.length) errors.push("At least one vehicle is required");
      if (Vehicles?.length) {
        Vehicles.forEach((v: any, i: number) => {
          if (!v.vehicle_make) errors.push(`Vehicles[${i}].vehicle_make is required`);
          if (!v.vehicle_model) errors.push(`Vehicles[${i}].vehicle_model is required`);
          if (!v.vehicle_model_year) errors.push(`Vehicles[${i}].vehicle_model_year is required`);
          if (v.vehicle_inop === undefined || v.vehicle_inop === null) errors.push(`Vehicles[${i}].vehicle_inop is required (0 or 1)`);
        });
      }
      if (errors.length) {
        await p.end();
        return res.status(422).json({ errors });
      }

      // Generate quote ID
      const seq = await p.query("UPDATE hv_quote_sequence SET current_value = current_value + 1 WHERE id='main' RETURNING current_value");
      const quoteId = String(seq.rows[0].current_value);

      // Normalize transport type
      const transportMap: Record<number, string> = { 1: "open", 2: "enclosed", 3: "driveaway" };
      const transportStr = transportMap[Number(transport_type)] || "open";

      // Parse ship_date from mm/dd/yyyy to yyyy-mm-dd
      let shipDateParsed: string | null = null;
      if (ship_date) {
        const parts = String(ship_date).split("/");
        if (parts.length === 3) {
          shipDateParsed = `${parts[2]}-${parts[0].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
        }
      }

      // Create the lead
      const customerName = [first_name, last_name].filter(Boolean).join(" ");
      const leadResult = await p.query(
        `INSERT INTO hv_leads (company_id, quote_id, name, email, phone,
          pickup_city, pickup_state, pickup_zip, dropoff_city, dropoff_state, dropoff_zip,
          ship_date, source, lead_source_id, transport_type, notes, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,'new') RETURNING *`,
        [cid, quoteId, customerName, email, phone,
         origin_city || null, origin_state || null, origin_postal_code || null,
         destination_city || null, destination_state || null, destination_postal_code || null,
         shipDateParsed, src.name, src.id, transportStr, comment_from_shipper || null]
      );
      const lead = leadResult.rows[0];

      // Create vehicles
      for (const v of Vehicles) {
        const operable = v.vehicle_inop === 0 || v.vehicle_inop === false;
        await p.query(
          "INSERT INTO hv_lead_vehicles (lead_id, year, make, model, operable, size) VALUES ($1,$2,$3,$4,$5,$6)",
          [lead.id, v.vehicle_model_year, v.vehicle_make, v.vehicle_model, operable, v.vehicle_type || null]
        );
      }

      // Update lead source stats
      await p.query(
        "UPDATE hv_lead_sources SET leads_count = leads_count + 1, last_received_at = NOW() WHERE id=$1",
        [src.id]
      );

      await p.end();
      res.json({ ok: true, lead_id: lead.id, quote_id: quoteId, message: `Lead received successfully — Quote #${quoteId}` });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Cancel order
  app.put("/api/hv/orders/:id/cancel", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      await p.query("UPDATE hv_orders SET status='cancelled', updated_at=NOW() WHERE id=$1 AND company_id=$2", [req.params.id, req.session.hvCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Carrier routes ────────────────────────────────────────────────────────

  // Helper: normalize a raw FMCSA carrier object
  function normalizeFmcsaCarrier(c: any) {
    const authorityStatus = c.commonAuthorityStatus === "A" ? "authorized"
      : c.commonAuthorityStatus === "I" ? "inactive" : "unauthorized";
    return {
      dot: String(c.dotNumber || ""),
      mc: c.docketNumber ? String(c.docketNumber) : "",
      name: c.legalName || c.dbaName || "",
      dba_name: c.dbaName || "",
      address: [c.phyStreet, c.phyCity, c.phyState, c.phyZip].filter(Boolean).join(", "),
      city: c.phyCity || "",
      state: c.phyState || "",
      zip: c.phyZip || "",
      phone: c.telephone || "",
      authority_status: authorityStatus,
      common_authority: c.commonAuthorityStatus || "",
      contract_authority: c.contractAuthorityStatus || "",
      allowed_to_operate: c.allowedToOperate || "N",
      insurance_on_file: (c.bipdInsuranceOnFile ?? 0) > 0,
      cargo_insurance: (c.cargoInsuranceOnFile ?? 0) > 0,
      total_power_units: c.totalPowerUnits || 0,
      total_drivers: c.totalDrivers || 0,
      raw: c,
    };
  }

  // FMCSA search — by name, DOT, or MC
  app.get("/api/hv/carriers/fmcsa", hvAuth, async (req: any, res: any) => {
    try {
      const { dot, mc, name } = req.query as Record<string, string>;
      const webKey = process.env.FMCSA_API_KEY;
      if (!webKey) return res.status(500).json({ error: "FMCSA API key not configured" });

      let url = "";
      let multi = false;
      if (dot) {
        url = `https://mobile.fmcsa.dot.gov/qc/services/carriers/${encodeURIComponent(dot)}?webKey=${webKey}`;
      } else if (mc) {
        url = `https://mobile.fmcsa.dot.gov/qc/services/carriers/docket/${encodeURIComponent(mc)}?webKey=${webKey}`;
      } else if (name) {
        url = `https://mobile.fmcsa.dot.gov/qc/services/carriers/name/${encodeURIComponent(name)}?webKey=${webKey}`;
        multi = true;
      } else {
        return res.status(400).json({ error: "Provide dot, mc, or name" });
      }

      const resp = await fetch(url, { headers: { "Accept": "application/json" } });
      if (!resp.ok) return res.status(resp.status).json({ error: "FMCSA API error" });
      const data = await resp.json() as any;

      if (multi) {
        const raw = Array.isArray(data.content) ? data.content : [];
        return res.json(raw.map((item: any) => normalizeFmcsaCarrier(item.carrier || item)));
      } else {
        const c = data?.content?.carrier;
        if (!c) return res.status(404).json({ error: "Carrier not found" });
        return res.json([normalizeFmcsaCarrier(c)]);
      }
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Legacy lookup route (keep for backward compat with dispatch/order forms)
  app.get("/api/hv/carriers/lookup", hvAuth, async (req: any, res: any) => {
    try {
      const { dot, mc } = req.query as Record<string, string>;
      const webKey = process.env.FMCSA_API_KEY;
      let url = "";
      if (dot) url = `https://mobile.fmcsa.dot.gov/qc/services/carriers/${dot}?webKey=${webKey}`;
      else if (mc) url = `https://mobile.fmcsa.dot.gov/qc/services/carriers/docket/${mc}?webKey=${webKey}`;
      else return res.status(400).json({ error: "Provide dot or mc" });
      const resp = await fetch(url, { headers: { "Accept": "application/json" } });
      const data = await resp.json() as any;
      const c = data?.content?.carrier;
      if (!c) return res.status(404).json({ error: "Carrier not found" });
      const n = normalizeFmcsaCarrier(c);
      res.json({ ...n, raw: c });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // List saved carriers with order counts
  app.get("/api/hv/carriers", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT c.*,
          COUNT(o.id)::int as order_count,
          MAX(o.created_at) as last_order_at
        FROM hv_carriers c
        LEFT JOIN hv_orders o ON o.carrier_id = c.id AND o.company_id = c.company_id
        WHERE c.company_id=$1
        GROUP BY c.id
        ORDER BY c.name ASC`, [cid]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Save (add/upsert) a carrier
  app.post("/api/hv/carriers", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { dot, mc, name, address, city, state, zip, phone, authority_status,
              common_authority, contract_authority, allowed_to_operate,
              insurance_on_file, cargo_insurance, total_power_units, total_drivers, notes } = req.body;
      if (!name) { await p.end(); return res.status(400).json({ error: "Carrier name required" }); }

      // Upsert by DOT if provided
      if (dot) {
        const ex = await p.query("SELECT id FROM hv_carriers WHERE company_id=$1 AND dot=$2", [cid, dot]);
        if (ex.rows.length) {
          await p.query(`UPDATE hv_carriers SET name=$1,mc=$2,address=$3,city=$4,state=$5,zip=$6,phone=$7,
            authority_status=$8,common_authority=$9,contract_authority=$10,allowed_to_operate=$11,
            insurance_on_file=$12,cargo_insurance=$13,total_power_units=$14,total_drivers=$15,notes=$16
            WHERE id=$17`,
            [name, mc||null, address||null, city||null, state||null, zip||null, phone||null,
             authority_status||null, common_authority||null, contract_authority||null, allowed_to_operate||null,
             insurance_on_file||false, cargo_insurance||false, total_power_units||null, total_drivers||null, notes||null,
             ex.rows[0].id]);
          const updated = await p.query("SELECT * FROM hv_carriers WHERE id=$1", [ex.rows[0].id]);
          await p.end(); return res.json(updated.rows[0]);
        }
      }
      const r = await p.query(`INSERT INTO hv_carriers
        (company_id,dot,mc,name,address,city,state,zip,phone,authority_status,common_authority,contract_authority,
         allowed_to_operate,insurance_on_file,cargo_insurance,total_power_units,total_drivers,notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *`,
        [cid, dot||null, mc||null, name, address||null, city||null, state||null, zip||null, phone||null,
         authority_status||null, common_authority||null, contract_authority||null, allowed_to_operate||null,
         insurance_on_file||false, cargo_insurance||false, total_power_units||null, total_drivers||null, notes||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Update a saved carrier (notes etc)
  app.patch("/api/hv/carriers/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { notes } = req.body;
      const r = await p.query(
        "UPDATE hv_carriers SET notes=$1 WHERE id=$2 AND company_id=$3 RETURNING *",
        [notes, req.params.id, cid]);
      await p.end();
      if (!r.rows.length) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Delete a saved carrier
  app.delete("/api/hv/carriers/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      await p.query("UPDATE hv_orders SET carrier_id=NULL WHERE carrier_id=$1 AND company_id=$2", [req.params.id, cid]);
      await p.query("DELETE FROM hv_carriers WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Vault routes ───────────────────────────────────────────────────────────

  const vaultStorage = multer.diskStorage({
    destination: (req: any, file: any, cb: any) => {
      const cid = req.session?.hvCompanyId || "0";
      const { year, folder_path } = req.body;
      const safe = (s: string) => s.replace(/\.\./g, "").replace(/[^a-zA-Z0-9 _\-/]/g, "_");
      const dir = path.join("uploads", "vault", String(cid), String(year || ""), safe(folder_path || ""));
      fs.mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    filename: (_req: any, file: any, cb: any) => {
      const ts = Date.now();
      cb(null, `${ts}_${file.originalname.replace(/[^a-zA-Z0-9._-]/g, "_")}`);
    },
  });
  const vaultUpload = multer({ storage: vaultStorage, limits: { fileSize: 25 * 1024 * 1024 } });

  // Verify vault PIN
  app.post("/api/hv/vault/pin/verify", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { pin } = req.body;
      const r = await p.query("SELECT pin FROM hv_vault_pins WHERE company_id=$1", [cid]);
      const stored = r.rows.length ? r.rows[0].pin : "1111";
      await p.end();
      if (String(pin) === String(stored)) return res.json({ ok: true });
      res.status(401).json({ error: "Incorrect PIN" });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Update vault PIN
  app.post("/api/hv/vault/pin/update", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { pin } = req.body;
      if (!pin || !/^\d{4}$/.test(pin)) { await p.end(); return res.status(400).json({ error: "PIN must be 4 digits" }); }
      await p.query("INSERT INTO hv_vault_pins (company_id, pin) VALUES ($1,$2) ON CONFLICT (company_id) DO UPDATE SET pin=$2, updated_at=NOW()", [cid, pin]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // List files in a vault folder
  app.get("/api/hv/vault/files", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { year, folder_path } = req.query as Record<string, string>;
      let q = "SELECT * FROM hv_vault_files WHERE company_id=$1 AND year=$2";
      const vals: any[] = [cid, year || new Date().getFullYear()];
      if (folder_path !== undefined) { q += " AND folder_path=$3"; vals.push(folder_path); }
      q += " ORDER BY created_at DESC";
      const r = await p.query(q, vals);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // List vault years that have files
  app.get("/api/hv/vault/years", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query("SELECT DISTINCT year FROM hv_vault_files WHERE company_id=$1 ORDER BY year DESC", [cid]);
      await p.end();
      const years: number[] = r.rows.map((row: any) => row.year);
      const curYear = new Date().getFullYear();
      if (!years.includes(curYear)) years.unshift(curYear);
      if (!years.includes(curYear - 1)) years.push(curYear - 1);
      res.json(years.sort((a: number, b: number) => b - a));
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Upload file to vault
  app.post("/api/hv/vault/files", hvAuth, vaultUpload.single("file"), async (req: any, res: any) => {
    try {
      if (!req.file) return res.status(400).json({ error: "No file provided" });
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const { year, folder_path, file_type, order_id } = req.body;
      const r = await p.query(
        "INSERT INTO hv_vault_files (company_id, year, folder_path, filename, original_name, file_size, mime_type, file_type, order_id, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
        [cid, year || new Date().getFullYear(), folder_path || "", req.file.filename, req.file.originalname, req.file.size, req.file.mimetype, file_type || "other", order_id || null, uid]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Download vault file
  app.get("/api/hv/vault/files/:id/download", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query("SELECT * FROM hv_vault_files WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      await p.end();
      if (!r.rows.length) return res.status(404).json({ error: "File not found" });
      const f = r.rows[0];
      const safe = (s: string) => s.replace(/\.\./g, "").replace(/[^a-zA-Z0-9 _\-/]/g, "_");
      const filePath = path.join("uploads", "vault", String(cid), String(f.year), safe(f.folder_path), f.filename);
      if (!fs.existsSync(filePath)) return res.status(404).json({ error: "File not found on disk" });
      res.setHeader("Content-Disposition", `attachment; filename="${f.original_name || f.filename}"`);
      res.setHeader("Content-Type", f.mime_type || "application/octet-stream");
      res.sendFile(path.resolve(filePath));
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Delete vault file
  app.delete("/api/hv/vault/files/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query("SELECT * FROM hv_vault_files WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      if (!r.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const f = r.rows[0];
      const safe = (s: string) => s.replace(/\.\./g, "").replace(/[^a-zA-Z0-9 _\-/]/g, "_");
      const filePath = path.join("uploads", "vault", String(cid), String(f.year), safe(f.folder_path), f.filename);
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      await p.query("DELETE FROM hv_vault_files WHERE id=$1", [req.params.id]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get orders for vault folder suggestions (month + year)
  app.get("/api/hv/vault/orders", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { year, month } = req.query as Record<string, string>;
      const monthNum = parseInt(month || "0");
      let q = `SELECT id, quote_id, customer_name, created_at FROM hv_orders WHERE company_id=$1`;
      const vals: any[] = [cid];
      if (year) { q += ` AND EXTRACT(YEAR FROM created_at)=$2`; vals.push(year); }
      if (monthNum) { q += ` AND EXTRACT(MONTH FROM created_at)=$${vals.length + 1}`; vals.push(monthNum); }
      q += " ORDER BY created_at DESC";
      const r = await p.query(q, vals);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Accounting routes ──────────────────────────────────────────────────────

  // List accounting entries
  app.get("/api/hv/accounting", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { order_id, type } = req.query as Record<string, string>;
      let q = `SELECT ae.*, o.quote_id, o.customer_name
        FROM hv_accounting_entries ae
        LEFT JOIN hv_orders o ON ae.order_id = o.id
        WHERE ae.company_id=$1`;
      const vals: any[] = [cid];
      if (order_id) { q += ` AND ae.order_id=$${vals.length + 1}`; vals.push(order_id); }
      if (type) { q += ` AND ae.type=$${vals.length + 1}`; vals.push(type); }
      q += " ORDER BY ae.created_at DESC LIMIT 200";
      const r = await p.query(q, vals);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Create accounting entry
  app.post("/api/hv/accounting", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { order_id, type, amount, processing_fee, reference, description, payment_method, payment_date, status, notes } = req.body;
      if (!amount) { await p.end(); return res.status(400).json({ error: "Amount required" }); }
      const r = await p.query(
        "INSERT INTO hv_accounting_entries (company_id,order_id,type,amount,processing_fee,reference,description,payment_method,payment_date,status,notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *",
        [cid, order_id||null, type||"payment_received", amount, processing_fee||0, reference||null, description||null, payment_method||null, payment_date||null, status||"completed", notes||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Update accounting entry
  app.patch("/api/hv/accounting/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { type, amount, processing_fee, reference, description, payment_method, payment_date, status, notes } = req.body;
      const r = await p.query(
        "UPDATE hv_accounting_entries SET type=$1,amount=$2,processing_fee=$3,reference=$4,description=$5,payment_method=$6,payment_date=$7,status=$8,notes=$9 WHERE id=$10 AND company_id=$11 RETURNING *",
        [type, amount, processing_fee||0, reference||null, description||null, payment_method||null, payment_date||null, status||"completed", notes||null, req.params.id, cid]);
      await p.end();
      if (!r.rows.length) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Delete accounting entry
  app.delete("/api/hv/accounting/:id", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      await p.query("DELETE FROM hv_accounting_entries WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Dialer routes ──────────────────────────────────────────────────────────

  // Build call queue — Momentum mode (by kanban_status)
  app.get("/api/hv/dialer/queue/momentum", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const { statuses, my_leads } = req.query as Record<string, string>;
      const statusList: string[] = statuses ? statuses.split(",").filter(Boolean) : ["new_leads"];
      const placeholders = statusList.map((_: string, i: number) => `$${i + 2}`).join(",");
      let q = `SELECT l.*, u.name as assignee_name,
          (SELECT MAX(created_at) FROM hv_lead_activities WHERE lead_id=l.id) as last_activity_at,
          (SELECT COUNT(*)::int FROM hv_call_logs WHERE lead_id=l.id) as call_count
        FROM hv_leads l LEFT JOIN hv_users u ON u.id::text = l.assigned_to::text
        WHERE l.company_id=$1 AND l.kanban_status IN (${placeholders})`;
      const vals: any[] = [cid, ...statusList];
      if (my_leads === "true") { q += ` AND l.assigned_to=$${vals.length + 1}`; vals.push(String(uid)); }
      q += " ORDER BY l.created_at ASC LIMIT 200";
      const r = await p.query(q, vals);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Build call queue — Strategic mode (advanced filters)
  app.get("/api/hv/dialer/queue/strategic", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const { statuses, pickup_city, dropoff_city, pickup_state, dropoff_state, lead_source_id, ship_date_from, ship_date_to, last_activity_days } = req.query as Record<string, string>;
      let q = `SELECT l.*, u.name as assignee_name,
          (SELECT MAX(created_at) FROM hv_lead_activities WHERE lead_id=l.id) as last_activity_at,
          (SELECT COUNT(*)::int FROM hv_call_logs WHERE lead_id=l.id) as call_count
        FROM hv_leads l LEFT JOIN hv_users u ON u.id::text = l.assigned_to::text
        WHERE l.company_id=$1`;
      const vals: any[] = [cid];
      if (statuses) {
        const list = statuses.split(",").filter(Boolean);
        if (list.length) { q += ` AND l.kanban_status IN (${list.map((_: string, i: number) => `$${vals.length + i + 1}`).join(",")})`; vals.push(...list); }
      }
      if (pickup_city) { q += ` AND LOWER(l.pickup_city) LIKE LOWER($${vals.length + 1})`; vals.push(`%${pickup_city}%`); }
      if (pickup_state) { q += ` AND LOWER(l.pickup_state) = LOWER($${vals.length + 1})`; vals.push(pickup_state); }
      if (dropoff_city) { q += ` AND LOWER(l.dropoff_city) LIKE LOWER($${vals.length + 1})`; vals.push(`%${dropoff_city}%`); }
      if (dropoff_state) { q += ` AND LOWER(l.dropoff_state) = LOWER($${vals.length + 1})`; vals.push(dropoff_state); }
      if (lead_source_id) { q += ` AND l.lead_source_id=$${vals.length + 1}`; vals.push(lead_source_id); }
      if (ship_date_from) { q += ` AND l.ship_date >= $${vals.length + 1}`; vals.push(ship_date_from); }
      if (ship_date_to) { q += ` AND l.ship_date <= $${vals.length + 1}`; vals.push(ship_date_to); }
      if (last_activity_days) {
        q += ` AND (SELECT MAX(created_at) FROM hv_lead_activities WHERE lead_id=l.id) < NOW() - INTERVAL '${parseInt(last_activity_days)} days'`;
      }
      q += " ORDER BY l.ship_date ASC NULLS LAST, l.created_at ASC LIMIT 200";
      const r = await p.query(q, vals);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Log a call outcome
  app.post("/api/hv/dialer/log", hvAuth, async (req: any, res: any) => {
    const p = hvPool();
    try {
      const cid = req.session.hvCompanyId;
      const uid = req.session.hvUserId;
      const { lead_id, outcome, notes, callback_at, duration_seconds, update_kanban } = req.body;
      if (!lead_id || !outcome) return res.status(400).json({ error: "lead_id and outcome required" });
      // Tenant guard: ensure the lead belongs to this user's company before any write
      const ownR = await p.query("SELECT id FROM hv_leads WHERE id=$1 AND company_id=$2", [lead_id, cid]);
      if (!ownR.rows.length) return res.status(404).json({ error: "Lead not found" });
      await p.query(
        "INSERT INTO hv_call_logs (company_id, lead_id, user_id, outcome, notes, callback_at, duration_seconds) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [cid, lead_id, uid, outcome, notes || null, callback_at || null, duration_seconds || 0]);
      await p.query("UPDATE hv_leads SET last_called_at=NOW() WHERE id=$1 AND company_id=$2", [lead_id, cid]);
      // Stamp first-outreach for Time-to-Lead (TTL) on the very first call
      await p.query(
        "UPDATE hv_leads SET first_outreach_at=NOW(), first_outreach_type='call' WHERE id=$1 AND company_id=$2 AND first_outreach_at IS NULL",
        [lead_id, cid]
      );
      // Log as activity (auto-logged from integrated dialer)
      const userName = req.session.hvUserName || String(uid);
      const actContent = `Call: ${outcome}${notes ? ` — ${notes}` : ""}`;
      await p.query("INSERT INTO hv_lead_activities (lead_id, type, content, created_by) VALUES ($1,'call',$2,$3)",
        [lead_id, actContent, userName]);
      // Update kanban_status if requested
      if (update_kanban) {
        await p.query("UPDATE hv_leads SET kanban_status=$1 WHERE id=$2 AND company_id=$3", [update_kanban, lead_id, cid]);
      }
      res.json({ ok: true });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    } finally {
      await p.end();
    }
  });

  // Get call logs for a lead
  app.get("/api/hv/dialer/logs/:leadId", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(
        "SELECT cl.*, u.name as caller_name FROM hv_call_logs cl LEFT JOIN hv_users u ON cl.user_id = u.id WHERE cl.company_id=$1 AND cl.lead_id=$2 ORDER BY cl.created_at DESC LIMIT 20",
        [cid, req.params.leadId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Accounting summary stats
  app.get("/api/hv/accounting/summary", hvAuth, async (req: any, res: any) => {
    try {
      const p = hvPool();
      const cid = req.session.hvCompanyId;
      const r = await p.query(`
        SELECT
          COALESCE(SUM(CASE WHEN type='payment_received' THEN amount ELSE 0 END), 0) as total_received,
          COALESCE(SUM(CASE WHEN type='carrier_payment' THEN amount ELSE 0 END), 0) as total_paid,
          COALESCE(SUM(processing_fee), 0) as total_fees,
          COUNT(*)::int as entry_count
        FROM hv_accounting_entries WHERE company_id=$1`, [cid]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // =================== CARRIER TMS ===================
  const ctPool = () => new Pool({ connectionString: process.env.DATABASE_URL });

  const ctAuth = (req: any, res: any, next: any) => {
    if (!req.session?.ctUserId) return res.status(401).json({ error: "Not authenticated" });
    next();
  };

  // Auth
  app.post("/api/ct/auth/signup", async (req: any, res: any) => {
    try {
      const { companyName, mcNumber, dotNumber, email, phone, name, password } = req.body;
      if (!companyName || !email || !password || !name) return res.status(400).json({ error: "Missing required fields" });
      const p = ctPool();
      const existing = await p.query("SELECT id FROM ct_users WHERE email=$1", [email.toLowerCase()]);
      if (existing.rows.length > 0) { await p.end(); return res.status(400).json({ error: "Email already in use" }); }
      const bcrypt = await import("bcryptjs");
      const hash = await bcrypt.default.hash(password, 10);
      const co = await p.query(
        "INSERT INTO ct_companies (name, mc_number, dot_number, email, phone) VALUES ($1,$2,$3,$4,$5) RETURNING *",
        [companyName, mcNumber || null, dotNumber || null, email.toLowerCase(), phone || null]
      );
      const company = co.rows[0];
      const u = await p.query(
        "INSERT INTO ct_users (company_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,'admin') RETURNING *",
        [company.id, name, email.toLowerCase(), hash]
      );
      const user = u.rows[0];
      await p.end();
      req.session.ctUserId = user.id;
      req.session.ctCompanyId = company.id;
      req.session.ctUserRole = "admin";
      req.session.save();
      res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role }, company });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/auth/login", async (req: any, res: any) => {
    try {
      const { email, password } = req.body;
      const p = ctPool();
      const r = await p.query("SELECT u.*, c.name as company_name FROM ct_users u JOIN ct_companies c ON c.id=u.company_id WHERE u.email=$1", [email.toLowerCase()]);
      await p.end();
      if (!r.rows.length) return res.status(401).json({ error: "Invalid credentials" });
      const user = r.rows[0];
      const bcrypt = await import("bcryptjs");
      const ok = await bcrypt.default.compare(password, user.password_hash);
      if (!ok) return res.status(401).json({ error: "Invalid credentials" });
      req.session.ctUserId = user.id;
      req.session.ctCompanyId = user.company_id;
      req.session.ctUserRole = user.role;
      req.session.save();
      res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role, companyName: user.company_name } });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/auth/me", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT u.*, c.name as company_name, c.mc_number, c.dot_number FROM ct_users u JOIN ct_companies c ON c.id=u.company_id WHERE u.id=$1", [req.session.ctUserId]);
      await p.end();
      if (!r.rows.length) return res.status(401).json({ error: "Not found" });
      const u = r.rows[0];
      res.json({ id: u.id, name: u.name, email: u.email, role: u.role, companyName: u.company_name, companyId: u.company_id, mcNumber: u.mc_number, dotNumber: u.dot_number });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/auth/logout", (req: any, res: any) => {
    req.session.ctUserId = undefined;
    req.session.ctCompanyId = undefined;
    req.session.ctUserRole = undefined;
    req.session.save();
    res.json({ ok: true });
  });

  // Loadboard — pulls from hv_load_posts (broker loads) joined with hv_orders for route info
  app.get("/api/ct/loadboard", ctAuth, async (req: any, res: any) => {
    try {
      const { origin_state, dest_state, origin_city, dest_city, vehicle_type, payment_terms } = req.query;
      const p = ctPool();
      let q = `SELECT lp.*, lp.total_amount as amount,
        COALESCE(o.pickup_city, l.pickup_city) as origin_city,
        COALESCE(o.pickup_state, l.pickup_state) as origin_state,
        COALESCE(o.pickup_zip, l.pickup_zip) as pickup_zip,
        COALESCE(o.pickup_address, l.pickup_address) as origin_address,
        COALESCE(o.dropoff_city, l.dropoff_city) as dest_city,
        COALESCE(o.dropoff_state, l.dropoff_state) as dest_state,
        COALESCE(o.dropoff_zip, l.dropoff_zip) as dropoff_zip,
        COALESCE(o.dropoff_address, l.dropoff_address) as dest_address,
        COALESCE(o.order_number, 'L-' || l.id::text) as order_number,
        CASE WHEN lp.target='ratescout' THEN NULL ELSE hc.name END as broker_company,
        (lp.target='ratescout') as is_anonymous,
        COALESCE(
          (SELECT COUNT(*) FROM hv_order_vehicles WHERE order_id=o.id)::int,
          (SELECT COUNT(*) FROM hv_lead_vehicles WHERE lead_id=l.id)::int,
          0
        ) as vehicle_count,
        COALESCE(
          (SELECT CONCAT(year,' ',make,' ',model) FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT CONCAT(year,' ',make,' ',model) FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_info,
        COALESCE(
          (SELECT year FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT year FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_year,
        COALESCE(
          (SELECT make FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT make FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_make,
        COALESCE(
          (SELECT model FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT model FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_model,
        COALESCE(
          (SELECT size FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT size FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_type,
        COALESCE(
          (SELECT operable FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT operable FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_operable,
        CASE WHEN lp.target='ratescout' THEN NULL ELSE (SELECT email FROM hv_users WHERE company_id=lp.company_id AND active=true ORDER BY created_at LIMIT 1) END as broker_email,
        CASE WHEN lp.target='ratescout' THEN NULL ELSE (SELECT name FROM hv_users WHERE company_id=lp.company_id AND active=true ORDER BY created_at LIMIT 1) END as broker_contact_name,
        lp.pickup_date as broker_pickup_date, lp.dropoff_date as broker_dropoff_date,
        COALESCE(bid_counts.bid_count, 0) as bid_count,
        my_bid.id as my_bid_id, my_bid.proposed_amount as my_bid_amount,
        my_bid.proposed_payment_terms as my_bid_terms, my_bid.status as my_bid_status,
        my_bid.bid_type as my_bid_type
        FROM hv_load_posts lp
        LEFT JOIN hv_orders o ON o.id = lp.order_id
        LEFT JOIN hv_leads l ON l.id = lp.lead_id
        LEFT JOIN hv_companies hc ON hc.id = lp.company_id
        LEFT JOIN (SELECT load_post_id, COUNT(*) as bid_count FROM ct_load_bids WHERE status='pending' GROUP BY load_post_id) bid_counts ON bid_counts.load_post_id = lp.id
        LEFT JOIN ct_load_bids my_bid ON my_bid.load_post_id = lp.id AND my_bid.company_id = $1
        WHERE lp.status IN ('active','open')
        AND (o.id IS NOT NULL OR l.id IS NOT NULL)
        AND my_bid.id IS NULL`;
      const params: any[] = [req.session.ctCompanyId];
      let idx = 2;
      if (origin_state) { q += ` AND COALESCE(o.pickup_state, l.pickup_state) ILIKE $${idx++}`; params.push(`%${origin_state}%`); }
      if (dest_state) { q += ` AND COALESCE(o.dropoff_state, l.dropoff_state) ILIKE $${idx++}`; params.push(`%${dest_state}%`); }
      if (origin_city) { q += ` AND COALESCE(o.pickup_city, l.pickup_city) ILIKE $${idx++}`; params.push(`%${origin_city}%`); }
      if (dest_city) { q += ` AND COALESCE(o.dropoff_city, l.dropoff_city) ILIKE $${idx++}`; params.push(`%${dest_city}%`); }
      if (vehicle_type) { q += ` AND COALESCE((SELECT size FROM hv_order_vehicles WHERE order_id=o.id LIMIT 1),(SELECT size FROM hv_lead_vehicles WHERE lead_id=l.id LIMIT 1)) ILIKE $${idx++}`; params.push(`%${vehicle_type}%`); }
      if (payment_terms) { q += ` AND lp.payment_terms = $${idx++}`; params.push(payment_terms); }
      q += ` ORDER BY lp.posted_at DESC LIMIT 200`;
      const r = await p.query(q, params);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/loadboard/bid", ctAuth, async (req: any, res: any) => {
    try {
      const { load_post_id, proposed_amount, original_amount, proposed_payment_terms, original_payment_terms, notes, pickup_date, dropoff_date, bid_type } = req.body;
      const p = ctPool();
      const existing = await p.query("SELECT id FROM ct_load_bids WHERE company_id=$1 AND load_post_id=$2 AND status NOT IN ('rejected')", [req.session.ctCompanyId, load_post_id]);
      let r;
      if (existing.rows.length) {
        r = await p.query("UPDATE ct_load_bids SET proposed_amount=$1, proposed_payment_terms=$2, notes=$3, status='pending', pickup_date=$4, dropoff_date=$5, bid_type=$6 WHERE id=$7 RETURNING *",
          [proposed_amount, proposed_payment_terms, notes, pickup_date || null, dropoff_date || null, bid_type || 'offer', existing.rows[0].id]);
      } else {
        r = await p.query(
          "INSERT INTO ct_load_bids (company_id, load_post_id, proposed_amount, original_amount, proposed_payment_terms, original_payment_terms, notes, pickup_date, dropoff_date, bid_type) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
          [req.session.ctCompanyId, load_post_id, proposed_amount, original_amount, proposed_payment_terms, original_payment_terms, notes, pickup_date || null, dropoff_date || null, bid_type || 'offer']
        );
      }
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/loadboard/bids/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("UPDATE ct_load_bids SET status='cancelled' WHERE id=$1 AND company_id=$2 AND status='pending'", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/loadboard/bids", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(`SELECT b.*,
        COALESCE(o.pickup_city, l.pickup_city) as origin_city,
        COALESCE(o.pickup_state, l.pickup_state) as origin_state,
        COALESCE(o.pickup_zip, l.pickup_zip) as pickup_zip,
        COALESCE(o.dropoff_city, l.dropoff_city) as dest_city,
        COALESCE(o.dropoff_state, l.dropoff_state) as dest_state,
        COALESCE(o.dropoff_zip, l.dropoff_zip) as dropoff_zip,
        COALESCE(o.order_number, 'L-' || l.id::text) as order_number,
        lp.total_amount as posted_amount, lp.payment_terms as posted_payment_terms,
        lp.pickup_date as broker_pickup_date, lp.dropoff_date as broker_dropoff_date,
        CASE WHEN lp.target='ratescout' THEN NULL ELSE hc.name END as broker_company,
        (lp.target='ratescout') as is_anonymous,
        CASE WHEN lp.target='ratescout' THEN NULL ELSE (SELECT email FROM hv_users WHERE company_id=lp.company_id AND active=true ORDER BY created_at LIMIT 1) END as broker_email,
        COALESCE(
          (SELECT CONCAT(year,' ',make,' ',model) FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT CONCAT(year,' ',make,' ',model) FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_info,
        COALESCE(
          (SELECT year FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT year FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_year,
        COALESCE(
          (SELECT make FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT make FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_make,
        COALESCE(
          (SELECT model FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT model FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_model,
        COALESCE(
          (SELECT size FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
          (SELECT size FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)
        ) as vehicle_type
        FROM ct_load_bids b
        LEFT JOIN hv_load_posts lp ON lp.id=b.load_post_id
        LEFT JOIN hv_orders o ON o.id=lp.order_id
        LEFT JOIN hv_leads l ON l.id=lp.lead_id
        LEFT JOIN hv_companies hc ON hc.id=lp.company_id
        WHERE b.company_id=$1 ORDER BY b.created_at DESC`, [req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Won Loads
  app.get("/api/ct/won-loads", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(`SELECT wl.*,
        COALESCE(wl.carrier_amount, wl.amount) as carrier_amount,
        COALESCE(wl.carrier_payment_terms, wl.payment_terms) as carrier_payment_terms,
        wl.broker_name as broker_company,
        wl.truck_id as assigned_truck_id,
        wl.driver_id as assigned_driver_id,
        wl.delivery_date as dropoff_date,
        TRIM(CONCAT(COALESCE(wl.vehicle_year,''),' ',COALESCE(wl.vehicle_make,''),' ',COALESCE(wl.vehicle_model,''))) as vehicle_info,
        COALESCE(o.order_number, wl.external_load_id) as order_number,
        o.pickup_zip, o.dropoff_zip,
        t.unit_number as truck_unit, t.make as truck_make, t.model as truck_model, t.name as truck_name,
        d.name as driver_name
        FROM ct_won_loads wl
        LEFT JOIN hv_load_posts lp ON lp.id = wl.source_load_id
        LEFT JOIN hv_orders o ON o.id = lp.order_id
        LEFT JOIN ct_trucks t ON t.id=wl.truck_id
        LEFT JOIN ct_drivers d ON d.id=wl.driver_id
        WHERE wl.company_id=$1 ORDER BY wl.created_at DESC`, [req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/ct/won-loads/:id/assign", ctAuth, async (req: any, res: any) => {
    try {
      const { truck_id, driver_id } = req.body;
      const p = ctPool();
      const r = await p.query("UPDATE ct_won_loads SET truck_id=$1, driver_id=$2 WHERE id=$3 AND company_id=$4 RETURNING *",
        [truck_id || null, driver_id || null, req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/ct/won-loads/:id/status", ctAuth, async (req: any, res: any) => {
    try {
      const { status } = req.body;
      const now = new Date();
      const p = ctPool();
      const extra = status === "in_transit" ? ", picked_up_at=$3" : status === "delivered" ? ", delivered_at=$3" : "";
      const vals = status === "in_transit" || status === "delivered"
        ? [status, req.params.id, now, req.session.ctCompanyId]
        : [status, req.params.id, req.session.ctCompanyId];
      const idxCo = status === "in_transit" || status === "delivered" ? 4 : 3;
      const r = await p.query(`UPDATE ct_won_loads SET status=$1${extra} WHERE id=$2 AND company_id=$${idxCo} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/won-loads", ctAuth, async (req: any, res: any) => {
    try {
      const { external_load_id, load_source, broker_name, broker_phone, broker_email,
        origin_city, origin_state, origin_address, origin_contact_name, origin_contact_phone,
        dest_city, dest_state, dest_address, dest_contact_name, dest_contact_phone,
        vehicle_year, vehicle_make, vehicle_model, vehicle_vin,
        amount, payment_terms, notes, pickup_date, delivery_date } = req.body;
      const p = ctPool();
      const r = await p.query(`INSERT INTO ct_won_loads (company_id, external_load_id, load_source, broker_name, broker_phone, broker_email,
        origin_city, origin_state, origin_address, origin_contact_name, origin_contact_phone,
        dest_city, dest_state, dest_address, dest_contact_name, dest_contact_phone,
        vehicle_year, vehicle_make, vehicle_model, vehicle_vin, amount, payment_terms, notes, pickup_date, delivery_date)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25) RETURNING *`,
        [req.session.ctCompanyId, external_load_id||null, load_source||'offline', broker_name||null, broker_phone||null, broker_email||null,
         origin_city||null, origin_state||null, origin_address||null, origin_contact_name||null, origin_contact_phone||null,
         dest_city||null, dest_state||null, dest_address||null, dest_contact_name||null, dest_contact_phone||null,
         vehicle_year||null, vehicle_make||null, vehicle_model||null, vehicle_vin||null,
         amount||null, payment_terms||'NET30', notes||null, pickup_date||null, delivery_date||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/ct/won-loads/:id", ctAuth, async (req: any, res: any) => {
    try {
      const fields = req.body;
      const allowed = ['status','truck_id','driver_id','notes','pickup_date','delivery_date','amount','payment_terms',
        'broker_name','broker_phone','broker_email','origin_address','origin_contact_name','origin_contact_phone',
        'dest_address','dest_contact_name','dest_contact_phone','vehicle_vin'];
      const sets: string[] = [];
      const vals: any[] = [];
      let idx = 1;
      for (const k of allowed) {
        if (k in fields) { sets.push(`${k}=$${idx++}`); vals.push(fields[k]); }
      }
      if (!sets.length) return res.status(400).json({ error: "No valid fields" });
      vals.push(req.params.id, req.session.ctCompanyId);
      const p = ctPool();
      const r = await p.query(`UPDATE ct_won_loads SET ${sets.join(',')} WHERE id=$${idx++} AND company_id=$${idx} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/won-loads/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_won_loads WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Trucks
  app.get("/api/ct/trucks", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(`SELECT t.*, d.name as driver_name,
        COALESCE(fuel.monthly_fuel,0) as this_month_fuel
        FROM ct_trucks t
        LEFT JOIN ct_drivers d ON d.id=t.id
        LEFT JOIN (SELECT truck_id, SUM(amount_usd) as monthly_fuel FROM ct_fuel_entries WHERE month=EXTRACT(MONTH FROM NOW()) AND year=EXTRACT(YEAR FROM NOW()) GROUP BY truck_id) fuel ON fuel.truck_id=t.id
        WHERE t.company_id=$1 ORDER BY t.created_at DESC`, [req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/trucks", ctAuth, async (req: any, res: any) => {
    try {
      const { year, make, model, vin, license_plate, plate_state, notes, name, primary_driver_id } = req.body;
      const p = ctPool();
      const r = await p.query("INSERT INTO ct_trucks (company_id,year,make,model,vin,license_plate,plate_state,notes,name,primary_driver_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *",
        [req.session.ctCompanyId, year||null, make||null, model||null, vin||null, license_plate||null, plate_state||null, notes||null, name||null, primary_driver_id||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/ct/trucks/:id", ctAuth, async (req: any, res: any) => {
    try {
      const allowed = ['year','make','model','vin','license_plate','plate_state','status','notes','name','primary_driver_id'];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const k of allowed) { if (k in req.body) { sets.push(`${k}=$${idx++}`); vals.push(req.body[k]); } }
      if (!sets.length) return res.status(400).json({ error: "No valid fields" });
      vals.push(req.params.id, req.session.ctCompanyId);
      const p = ctPool();
      const r = await p.query(`UPDATE ct_trucks SET ${sets.join(',')} WHERE id=$${idx++} AND company_id=$${idx} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/trucks/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_trucks WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/trucks/:id/fuel", ctAuth, async (req: any, res: any) => {
    try {
      const { month, year, amount_usd, gallons, notes } = req.body;
      const p = ctPool();
      const r = await p.query("INSERT INTO ct_fuel_entries (company_id,truck_id,month,year,amount_usd,gallons,notes) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [req.session.ctCompanyId, req.params.id, month, year, amount_usd||null, gallons||null, notes||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/trucks/:id/fuel", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT * FROM ct_fuel_entries WHERE truck_id=$1 AND company_id=$2 ORDER BY year DESC, month DESC LIMIT 24", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Truck Documents ───────────────────────────────────────────────────────
  app.get("/api/ct/trucks/:id/documents", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(
        "SELECT id, name, file_type, file_size, uploaded_at FROM ct_truck_documents WHERE truck_id=$1 AND company_id=$2 ORDER BY uploaded_at DESC",
        [req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/trucks/:id/documents/:docId/data", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(
        "SELECT name, file_type, file_data FROM ct_truck_documents WHERE id=$1 AND truck_id=$2 AND company_id=$3",
        [req.params.docId, req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
      const { name, file_type, file_data } = r.rows[0];
      const buf = Buffer.from(file_data, "base64");
      res.setHeader("Content-Type", file_type || "application/octet-stream");
      res.setHeader("Content-Disposition", `attachment; filename="${name}"`);
      res.send(buf);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/trucks/:id/documents", ctAuth, async (req: any, res: any) => {
    try {
      const { name, file_type, file_size, file_data } = req.body;
      if (!name || !file_data) return res.status(400).json({ error: "name and file_data required" });
      const p = ctPool();
      const r = await p.query(
        "INSERT INTO ct_truck_documents (company_id, truck_id, name, file_type, file_size, file_data) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, name, file_type, file_size, uploaded_at",
        [req.session.ctCompanyId, req.params.id, name, file_type || null, file_size || null, file_data]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/trucks/:id/documents/:docId", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_truck_documents WHERE id=$1 AND truck_id=$2 AND company_id=$3", [req.params.docId, req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Truck Tolls ──────────────────────────────────────────────────────────
  app.get("/api/ct/trucks/:id/tolls", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(
        "SELECT * FROM ct_truck_tolls WHERE truck_id=$1 AND company_id=$2 ORDER BY toll_date DESC, created_at DESC LIMIT 50",
        [req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/trucks/:id/tolls", ctAuth, async (req: any, res: any) => {
    try {
      const { amount, location, toll_date, notes } = req.body;
      if (!amount) return res.status(400).json({ error: "amount required" });
      const p = ctPool();
      const r = await p.query(
        "INSERT INTO ct_truck_tolls (company_id, truck_id, amount, location, toll_date, notes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
        [req.session.ctCompanyId, req.params.id, amount, location || null, toll_date || null, notes || null]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/trucks/:id/tolls/:tollId", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_truck_tolls WHERE id=$1 AND truck_id=$2 AND company_id=$3", [req.params.tollId, req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Smart Search ─────────────────────────────────────────────────────────
  // State centroid coordinates for distance estimation
  const STATE_CENTROIDS: Record<string, [number, number]> = {
    AB:[53.9333,-116.5765],BC:[53.7267,-127.6476],MB:[56.4150,-98.7390],NB:[46.5653,-66.4619],
    NL:[53.1355,-57.6604],NS:[45.1585,-63.1469],NT:[64.8255,-124.8457],NU:[70.2998,-83.1076],
    ON:[51.2538,-85.3232],PE:[46.5107,-63.4168],QC:[53.0000,-70.0000],SK:[55.0000,-106.0000],YT:[64.2823,-135.0000],
    AL:[32.3617,-86.2792],AK:[64.2008,-153.4937],AZ:[34.0489,-111.0937],AR:[34.7998,-92.1999],
    CA:[36.7783,-119.4179],CO:[39.5501,-105.7821],CT:[41.6032,-73.0877],DE:[38.9108,-75.5277],
    FL:[27.6648,-81.5158],GA:[32.1656,-82.9001],HI:[19.8968,-155.5828],ID:[44.0682,-114.7420],
    IL:[40.6331,-89.3985],IN:[40.2672,-86.1349],IA:[41.8780,-93.0977],KS:[39.0119,-98.4842],
    KY:[37.8393,-84.2700],LA:[31.2449,-92.1450],ME:[45.2538,-69.4455],MD:[39.0458,-76.6413],
    MA:[42.4072,-71.3824],MI:[44.3148,-85.6024],MN:[46.7296,-94.6859],MS:[32.3547,-89.3985],
    MO:[37.9643,-91.8318],MT:[46.8797,-110.3626],NE:[41.4925,-99.9018],NV:[38.8026,-116.4194],
    NH:[43.1939,-71.5724],NJ:[40.0583,-74.4057],NM:[34.5199,-105.8701],NY:[43.2994,-74.2179],
    NC:[35.7596,-79.0193],ND:[47.5515,-101.0020],OH:[40.4173,-82.9071],OK:[35.0078,-97.0929],
    OR:[43.8041,-120.5542],PA:[41.2033,-77.1945],RI:[41.6809,-71.5118],SC:[33.8361,-81.1637],
    SD:[43.9695,-99.9018],TN:[35.5175,-86.5804],TX:[31.9686,-99.9018],UT:[39.3210,-111.0937],
    VT:[44.5588,-72.5778],VA:[37.4316,-78.6569],WA:[47.7511,-120.7401],WV:[38.5976,-80.4549],
    WI:[43.7844,-88.7879],WY:[43.0760,-107.2903],DC:[38.9072,-77.0369],
  };

  function stateDist(a: string, b: string): number {
    const ca = STATE_CENTROIDS[a?.toUpperCase()];
    const cb = STATE_CENTROIDS[b?.toUpperCase()];
    if (!ca || !cb) return 999;
    const dlat = (ca[0]-cb[0]) * Math.PI/180;
    const dlng = (ca[1]-cb[1]) * Math.PI/180;
    const sin2 = Math.sin(dlat/2)**2 + Math.cos(ca[0]*Math.PI/180)*Math.cos(cb[0]*Math.PI/180)*Math.sin(dlng/2)**2;
    return 3959 * 2 * Math.asin(Math.sqrt(sin2));
  }

  // Lightweight truck space usage (no loadboard scan)
  app.get("/api/ct/trucks/:id/space", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const truckR = await p.query("SELECT * FROM ct_trucks WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      if (!truckR.rows[0]) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const truck = truckR.rows[0];
      const trailerCapacity = Number(truck.trailer_capacity_units) || 9;
      const trailerLength   = Number(truck.trailer_length_ft) || 135;

      const loadedR = await p.query(
        `SELECT wl.vehicle_year, wl.vehicle_make, wl.vehicle_model
         FROM ct_won_loads wl WHERE wl.assigned_truck_id=$1 AND wl.company_id=$2 AND wl.status='in_transit'`,
        [req.params.id, req.session.ctCompanyId]
      );
      await p.end();

      let usedLengthFt = 0;
      const loadedWithDims = loadedR.rows.map((lv: any) => {
        const dim = decodeVehicleLength(lv.vehicle_year, lv.vehicle_make, lv.vehicle_model);
        usedLengthFt += dim.length_ft;
        return { ...lv, estimated_length_ft: dim.length_ft, vehicle_category: dim.category, confidence: dim.confidence };
      });

      res.json({
        trailer_capacity_units: trailerCapacity,
        trailer_length_ft: trailerLength,
        used_slots: loadedR.rows.length,
        used_length_ft: Math.round(usedLengthFt * 10) / 10,
        remaining_slots: Math.max(0, trailerCapacity - loadedR.rows.length),
        remaining_length_ft: Math.max(0, Math.round((trailerLength - usedLengthFt) * 10) / 10),
        loaded_vehicles: loadedWithDims,
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/trucks/:id/smart-search", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const companyId = req.session.ctCompanyId;

      // 1. Fetch truck
      const truckR = await p.query("SELECT * FROM ct_trucks WHERE id=$1 AND company_id=$2", [req.params.id, companyId]);
      if (!truckR.rows[0]) { await p.end(); return res.status(404).json({ error: "Truck not found" }); }
      const truck = truckR.rows[0];
      const trailerCapacity = Number(truck.trailer_capacity_units) || 9;
      const trailerLength   = Number(truck.trailer_length_ft) || 135;

      // 2. Fetch currently loaded vehicles (in_transit loads on this truck)
      const loadedR = await p.query(
        `SELECT wl.*, o.pickup_state as origin_state, o.dropoff_state as dest_state,
          (SELECT year FROM hv_order_vehicles WHERE order_id=wl.order_id LIMIT 1) as vehicle_year,
          (SELECT make FROM hv_order_vehicles WHERE order_id=wl.order_id LIMIT 1) as vehicle_make,
          (SELECT model FROM hv_order_vehicles WHERE order_id=wl.order_id LIMIT 1) as vehicle_model
         FROM ct_won_loads wl
         LEFT JOIN hv_orders o ON o.id = wl.order_id
         WHERE wl.assigned_truck_id=$1 AND wl.company_id=$2 AND wl.status='in_transit'`,
        [req.params.id, companyId]
      );
      const loadedVehicles = loadedR.rows;

      // 3. Calculate used space
      let usedSlots = loadedVehicles.length;
      let usedLengthFt = 0;
      for (const lv of loadedVehicles) {
        const dim = decodeVehicleLength(lv.vehicle_year, lv.vehicle_make, lv.vehicle_model);
        usedLengthFt += dim.length_ft;
      }
      const remainingSlots    = Math.max(0, trailerCapacity - usedSlots);
      const remainingLengthFt = Math.max(0, trailerLength - usedLengthFt);

      // 4. Determine truck's current route for route alignment
      const activeLoad = loadedVehicles.find(l => l.dest_state) || null;
      const truckDestState   = activeLoad?.dest_state || null;
      const truckOriginState = activeLoad?.origin_state || null;

      // 5. Fetch loadboard
      const boardR = await p.query(
        `SELECT lp.*, lp.total_amount as amount,
          COALESCE(o.pickup_city, l.pickup_city) as origin_city,
          COALESCE(o.pickup_state, l.pickup_state) as origin_state,
          COALESCE(o.pickup_zip, l.pickup_zip) as pickup_zip,
          COALESCE(o.dropoff_city, l.dropoff_city) as dest_city,
          COALESCE(o.dropoff_state, l.dropoff_state) as dest_state,
          COALESCE(o.dropoff_zip, l.dropoff_zip) as dropoff_zip,
          COALESCE(o.order_number, 'L-' || l.id::text) as order_number,
          hc.name as broker_company,
          COALESCE((SELECT COUNT(*) FROM hv_order_vehicles WHERE order_id=o.id)::int,(SELECT COUNT(*) FROM hv_lead_vehicles WHERE lead_id=l.id)::int,0) as vehicle_count,
          COALESCE((SELECT year FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),(SELECT year FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)) as vehicle_year,
          COALESCE((SELECT make FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),(SELECT make FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)) as vehicle_make,
          COALESCE((SELECT model FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),(SELECT model FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)) as vehicle_model,
          COALESCE((SELECT size FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),(SELECT size FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)) as vehicle_type,
          COALESCE((SELECT operable FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),(SELECT operable FROM hv_lead_vehicles WHERE lead_id=l.id ORDER BY id LIMIT 1)) as vehicle_operable,
          (SELECT email FROM hv_users WHERE company_id=lp.company_id AND active=true ORDER BY created_at LIMIT 1) as broker_email,
          (SELECT name FROM hv_users WHERE company_id=lp.company_id AND active=true ORDER BY created_at LIMIT 1) as broker_contact_name,
          lp.pickup_date as broker_pickup_date, lp.dropoff_date as broker_dropoff_date,
          COALESCE(bid_counts.bid_count, 0) as bid_count,
          my_bid.id as my_bid_id, my_bid.proposed_amount as my_bid_amount,
          my_bid.proposed_payment_terms as my_bid_terms, my_bid.status as my_bid_status,
          my_bid.bid_type as my_bid_type
         FROM hv_load_posts lp
         LEFT JOIN hv_orders o ON o.id = lp.order_id
         LEFT JOIN hv_leads l ON l.id = lp.lead_id
         LEFT JOIN hv_companies hc ON hc.id = lp.company_id
         LEFT JOIN (SELECT load_post_id, COUNT(*) as bid_count FROM ct_load_bids WHERE status='pending' GROUP BY load_post_id) bid_counts ON bid_counts.load_post_id = lp.id
         LEFT JOIN ct_load_bids my_bid ON my_bid.load_post_id = lp.id AND my_bid.company_id = $1
         WHERE lp.status IN ('active','open') AND my_bid.id IS NULL
         AND (o.id IS NOT NULL OR l.id IS NOT NULL)
         ORDER BY lp.posted_at DESC LIMIT 300`,
        [companyId]
      );
      await p.end();

      // 6. Score each load
      const results = boardR.rows.map((load: any) => {
        const dim = decodeVehicleLength(load.vehicle_year, load.vehicle_make, load.vehicle_model);
        const fit = assessFit(remainingSlots, remainingLengthFt, dim);

        // Route alignment score (0-5)
        let routeScore = 0;
        const loadOriginState = load.origin_state?.toUpperCase();
        const loadDestState   = load.dest_state?.toUpperCase();
        if (truckDestState && loadOriginState === truckDestState?.toUpperCase()) routeScore = 5; // pickup at truck's destination
        else if (truckOriginState && loadOriginState === truckOriginState?.toUpperCase()) routeScore = 3; // same origin area
        else if (truckDestState) {
          const dist = stateDist(loadOriginState, truckDestState);
          if (dist < 150) routeScore = 4;
          else if (dist < 350) routeScore = 2;
          else if (dist < 600) routeScore = 1;
        }

        // Revenue per estimated mile
        const loadDist = stateDist(load.origin_state, load.dest_state);
        const amount   = Number(load.amount) || 0;
        const revPerMile = loadDist > 0 ? amount / loadDist : 0;

        // Composite score
        const fitPoints = fit.result === "fits" ? 10 : fit.result === "may_fit" ? 5 : 0;
        const score = fitPoints + routeScore * 1.5 + Math.min(revPerMile * 0.5, 8);

        return {
          ...load,
          fit_result: fit.result,
          fit_reason: fit.reason,
          estimated_vehicle_length_ft: dim.length_ft,
          vehicle_confidence: dim.confidence,
          vehicle_category: dim.category,
          route_score: routeScore,
          estimated_load_distance_mi: Math.round(loadDist),
          revenue_per_mile: loadDist > 0 ? Math.round(revPerMile * 100) / 100 : null,
          score: Math.round(score * 10) / 10,
        };
      });

      // Sort: does_not_fit to bottom, then by score desc
      results.sort((a: any, b: any) => {
        if (a.fit_result === "does_not_fit" && b.fit_result !== "does_not_fit") return 1;
        if (b.fit_result === "does_not_fit" && a.fit_result !== "does_not_fit") return -1;
        return b.score - a.score;
      });

      res.json({
        truck: {
          ...truck,
          trailer_capacity_units: trailerCapacity,
          trailer_length_ft: trailerLength,
          used_slots: usedSlots,
          used_length_ft: Math.round(usedLengthFt * 10) / 10,
          remaining_slots: remainingSlots,
          remaining_length_ft: Math.round(remainingLengthFt * 10) / 10,
        },
        loads: results,
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Primary Hauls
  app.get("/api/ct/primary-hauls", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const hauls = await p.query(`SELECT ph.*, t.make as truck_make, t.model as truck_model, t.license_plate, d.name as driver_name
        FROM ct_primary_hauls ph
        LEFT JOIN ct_trucks t ON t.id=ph.truck_id
        LEFT JOIN ct_drivers d ON d.id=ph.driver_id
        WHERE ph.company_id=$1 ORDER BY ph.created_at DESC`, [req.session.ctCompanyId]);
      const loads = await p.query(`SELECT hl.haul_id, wl.* FROM ct_haul_loads hl JOIN ct_won_loads wl ON wl.id=hl.load_id WHERE wl.company_id=$1`, [req.session.ctCompanyId]);
      await p.end();
      const loadsByHaul: Record<number, any[]> = {};
      for (const l of loads.rows) { if (!loadsByHaul[l.haul_id]) loadsByHaul[l.haul_id] = []; loadsByHaul[l.haul_id].push(l); }
      res.json(hauls.rows.map(h => ({ ...h, loads: loadsByHaul[h.id] || [] })));
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/primary-hauls", ctAuth, async (req: any, res: any) => {
    try {
      const { name, truck_id, driver_id, origin_city, origin_state, dest_city, dest_state, total_amount, fuel_cost, toll_cost, expected_arrival, notes } = req.body;
      const p = ctPool();
      const r = await p.query(`INSERT INTO ct_primary_hauls (company_id,name,truck_id,driver_id,origin_city,origin_state,dest_city,dest_state,total_amount,fuel_cost,toll_cost,expected_arrival,notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [req.session.ctCompanyId, name||null, truck_id||null, driver_id||null, origin_city||null, origin_state||null, dest_city||null, dest_state||null,
         total_amount||null, fuel_cost||null, toll_cost||null, expected_arrival||null, notes||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/ct/primary-hauls/:id", ctAuth, async (req: any, res: any) => {
    try {
      const allowed = ['name','truck_id','driver_id','origin_city','origin_state','dest_city','dest_state','total_amount','fuel_cost','toll_cost','expected_arrival','notes','status'];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const k of allowed) { if (k in req.body) { sets.push(`${k}=$${idx++}`); vals.push(req.body[k]); } }
      if (!sets.length) return res.status(400).json({ error: "No valid fields" });
      vals.push(req.params.id, req.session.ctCompanyId);
      const p = ctPool();
      const r = await p.query(`UPDATE ct_primary_hauls SET ${sets.join(',')} WHERE id=$${idx++} AND company_id=$${idx} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/primary-hauls/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_haul_loads WHERE haul_id=$1", [req.params.id]);
      await p.query("DELETE FROM ct_primary_hauls WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/primary-hauls/:id/loads", ctAuth, async (req: any, res: any) => {
    try {
      const { load_id } = req.body;
      const p = ctPool();
      const exists = await p.query("SELECT id FROM ct_haul_loads WHERE haul_id=$1 AND load_id=$2", [req.params.id, load_id]);
      if (!exists.rows.length) await p.query("INSERT INTO ct_haul_loads (haul_id, load_id) VALUES ($1,$2)", [req.params.id, load_id]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/primary-hauls/:id/loads/:loadId", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_haul_loads WHERE haul_id=$1 AND load_id=$2", [req.params.id, req.params.loadId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Drivers
  app.get("/api/ct/drivers", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(`SELECT d.*, t.make as truck_make, t.model as truck_model, t.license_plate,
        COUNT(wl.id)::int as active_loads
        FROM ct_drivers d
        LEFT JOIN ct_trucks t ON t.id=d.truck_id
        LEFT JOIN ct_won_loads wl ON wl.driver_id=d.id AND wl.status NOT IN ('delivered','cancelled')
        WHERE d.company_id=$1 GROUP BY d.id, t.make, t.model, t.license_plate ORDER BY d.name`, [req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/drivers", ctAuth, async (req: any, res: any) => {
    try {
      const { name, email, phone, license_number, license_state, truck_id, pay_type, pay_rate, notes } = req.body;
      const p = ctPool();
      const r = await p.query(`INSERT INTO ct_drivers (company_id,name,email,phone,license_number,license_state,truck_id,pay_type,pay_rate,notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [req.session.ctCompanyId, name, email||null, phone||null, license_number||null, license_state||null, truck_id||null, pay_type||'commission', pay_rate||null, notes||null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/ct/drivers/:id", ctAuth, async (req: any, res: any) => {
    try {
      const allowed = ['name','email','phone','license_number','license_state','truck_id','pay_type','pay_rate','notes','active'];
      const sets: string[] = []; const vals: any[] = []; let idx = 1;
      for (const k of allowed) { if (k in req.body) { sets.push(`${k}=$${idx++}`); vals.push(req.body[k]); } }
      if (!sets.length) return res.status(400).json({ error: "No valid fields" });
      vals.push(req.params.id, req.session.ctCompanyId);
      const p = ctPool();
      const r = await p.query(`UPDATE ct_drivers SET ${sets.join(',')} WHERE id=$${idx++} AND company_id=$${idx} RETURNING *`, vals);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/drivers/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_drivers WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Messages ──────────────────────────────────────────────────────
  app.get("/api/ct/messages", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(`
        SELECT m.*, 
          CASE WHEN m.load_post_id IS NOT NULL THEN 'load_' || m.load_post_id ELSE 'general_' || m.id END as thread_key,
          CASE WHEN m.load_post_id IS NOT NULL THEN 
            COALESCE(lp.origin_city, '') || ' → ' || COALESCE(lp.dest_city, '') 
          ELSE 'General' END as thread_label,
          hc.name as broker_company, lp.origin_city, lp.dest_city
        FROM ct_messages m
        LEFT JOIN ct_loadboard_posts lp ON m.load_post_id = lp.id
        LEFT JOIN hv_companies hc ON lp.company_id = hc.id
        WHERE m.company_id = $1
        ORDER BY m.created_at ASC
      `, [req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/messages", ctAuth, async (req: any, res: any) => {
    try {
      const { load_post_id, won_load_id, message } = req.body;
      if (!message?.trim()) return res.status(400).json({ error: "Message required" });
      const p = ctPool();
      const userR = await p.query("SELECT name FROM ct_users WHERE id=$1", [req.session.ctUserId]);
      const senderName = userR.rows[0]?.name || "Carrier";
      const r = await p.query(
        "INSERT INTO ct_messages (company_id, load_post_id, won_load_id, sender_type, sender_id, sender_name, message) VALUES ($1,$2,$3,'carrier',$4,$5,$6) RETURNING *",
        [req.session.ctCompanyId, load_post_id||null, won_load_id||null, req.session.ctUserId, senderName, message.trim()]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Samsara Integration ────────────────────────────────────────────
  app.get("/api/ct/samsara/settings", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT api_key, enabled, last_sync_at FROM ct_samsara_settings WHERE company_id=$1", [req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows[0] || {});
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/samsara/settings", ctAuth, async (req: any, res: any) => {
    try {
      const { api_key, enabled, last_sync_at } = req.body;
      const p = ctPool();
      await p.query(`
        INSERT INTO ct_samsara_settings (company_id, api_key, enabled, last_sync_at)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (company_id) DO UPDATE SET
          api_key = COALESCE($2, ct_samsara_settings.api_key),
          enabled = COALESCE($3, ct_samsara_settings.enabled),
          last_sync_at = COALESCE($4::timestamp, ct_samsara_settings.last_sync_at)
      `, [req.session.ctCompanyId, api_key||null, enabled !== undefined ? enabled : null, last_sync_at||null]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/samsara/vehicles", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const settingsR = await p.query("SELECT api_key, enabled FROM ct_samsara_settings WHERE company_id=$1", [req.session.ctCompanyId]);
      await p.end();
      const settings = settingsR.rows[0];
      if (!settings?.enabled || !settings?.api_key) return res.status(400).json({ error: "Samsara not configured" });

      const response = await fetch("https://api.samsara.com/fleet/vehicles?limit=100", {
        headers: { Authorization: `Bearer ${settings.api_key}`, "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const errText = await response.text();
        return res.status(502).json({ error: `Samsara API error: ${response.status} — ${errText.slice(0, 200)}` });
      }
      const data: any = await response.json();
      res.json(data.data || []);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/samsara/vehicle-location", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const settingsR = await p.query("SELECT api_key, enabled FROM ct_samsara_settings WHERE company_id=$1", [req.session.ctCompanyId]);
      await p.end();
      const settings = settingsR.rows[0];
      if (!settings?.enabled || !settings?.api_key) return res.status(400).json({ error: "Samsara not configured" });
      const vehicleId = req.query.vehicleId;
      if (!vehicleId) return res.status(400).json({ error: "vehicleId required" });
      const response = await fetch(`https://api.samsara.com/fleet/vehicles/locations?vehicleIds=${encodeURIComponent(String(vehicleId))}`, {
        headers: { Authorization: `Bearer ${settings.api_key}`, "Content-Type": "application/json" },
      });
      if (!response.ok) {
        const errText = await response.text();
        return res.status(502).json({ error: `Samsara API error: ${response.status}` });
      }
      const data: any = await response.json();
      const loc = (data.data || [])[0];
      if (!loc) return res.status(404).json({ error: "No location data" });
      res.json({
        lat: loc.location?.latitude,
        lng: loc.location?.longitude,
        address: loc.location?.reverseGeo?.formattedLocation || null,
        heading: loc.location?.heading || 0,
        speed: loc.location?.speed || 0,
        updatedAt: loc.location?.time || null,
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Inspection Photos ──────────────────────────────────────────────
  app.get("/api/ct/won-loads/:id/inspection-photos", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(
        "SELECT id, type, filename, created_at FROM ct_inspection_photos WHERE won_load_id=$1 AND company_id=$2 ORDER BY created_at ASC",
        [req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/won-loads/:id/inspection-photos/:photoId/data", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(
        "SELECT photo_data FROM ct_inspection_photos WHERE id=$1 AND won_load_id=$2 AND company_id=$3",
        [req.params.photoId, req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
      res.json({ photo_data: r.rows[0].photo_data });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/won-loads/:id/inspection-photos", ctAuth, async (req: any, res: any) => {
    try {
      const { photos, type } = req.body; // photos: [{photo_data, filename}]
      if (!Array.isArray(photos) || photos.length === 0) return res.status(400).json({ error: "No photos" });
      const p = ctPool();
      // Check existing count
      const countR = await p.query(
        "SELECT COUNT(*) FROM ct_inspection_photos WHERE won_load_id=$1 AND company_id=$2 AND type=$3",
        [req.params.id, req.session.ctCompanyId, type || "pickup"]
      );
      const existing = parseInt(countR.rows[0].count);
      if (existing + photos.length > 15) {
        await p.end();
        return res.status(400).json({ error: `Max 15 photos per type. Already have ${existing}.` });
      }
      const inserted: any[] = [];
      for (const ph of photos) {
        const r = await p.query(
          "INSERT INTO ct_inspection_photos (company_id, won_load_id, type, photo_data, filename) VALUES ($1,$2,$3,$4,$5) RETURNING id, type, filename, created_at",
          [req.session.ctCompanyId, req.params.id, type || "pickup", ph.photo_data, ph.filename || null]
        );
        inserted.push(r.rows[0]);
      }
      await p.end();
      res.json(inserted);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/inspection-photos/:photoId", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_inspection_photos WHERE id=$1 AND company_id=$2", [req.params.photoId, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── eBOL ──────────────────────────────────────────────────────────
  app.get("/api/ct/won-loads/:id/bol", ctAuth, async (req: any, res: any) => {
    try {
      const { type } = req.query;
      const p = ctPool();
      const r = await p.query(
        "SELECT id, type, customer_name, customer_signature, notes, created_at FROM ct_bols WHERE won_load_id=$1 AND company_id=$2" + (type ? " AND type=$3" : "") + " ORDER BY created_at DESC",
        type ? [req.params.id, req.session.ctCompanyId, type] : [req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/won-loads/:id/bol", ctAuth, async (req: any, res: any) => {
    try {
      const { type, customer_name, customer_signature, notes, damages, items } = req.body;
      const p = ctPool();
      // Upsert: delete existing then insert
      await p.query("DELETE FROM ct_bols WHERE won_load_id=$1 AND company_id=$2 AND type=$3", [req.params.id, req.session.ctCompanyId, type || "pickup"]);
      const token = require('crypto').randomUUID();
      const r = await p.query(
        "INSERT INTO ct_bols (company_id, won_load_id, type, customer_name, customer_signature, notes, share_token) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *",
        [req.session.ctCompanyId, req.params.id, type || "pickup", customer_name || null, customer_signature || null, notes || null, token]
      );
      const bol = r.rows[0];
      // Save damages
      if (Array.isArray(damages) && damages.length) {
        for (const d of damages) {
          await p.query("INSERT INTO ct_bol_damages (bol_id, zone, code, event_type, notes) VALUES ($1,$2,$3,$4,$5)", [bol.id, d.zone, d.code, type || "pickup", d.notes || null]);
        }
      }
      // Save line items
      if (Array.isArray(items) && items.length) {
        for (const it of items) {
          await p.query("INSERT INTO ct_bol_items (bol_id, description, quantity, unit_price) VALUES ($1,$2,$3,$4)", [bol.id, it.description, it.quantity || 1, it.unit_price || null]);
        }
      }
      await p.end();
      res.json(bol);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Live Location ─────────────────────────────────────────────────
  app.post("/api/ct/location", ctAuth, async (req: any, res: any) => {
    if (!LOCATION_SHARING_ENABLED) {
      return res.json({ ok: true, sharing_disabled: true });
    }
    try {
      const { won_load_id, lat, lng } = req.body;
      if (!won_load_id || lat == null || lng == null) return res.status(400).json({ error: "Missing fields" });
      const p = ctPool();
      try {
        // Upsert: delete old entry for this load, insert new
        await p.query("DELETE FROM ct_location_updates WHERE won_load_id=$1 AND company_id=$2", [won_load_id, req.session.ctCompanyId]);
        await p.query(
          "INSERT INTO ct_location_updates (company_id, won_load_id, lat, lng) VALUES ($1,$2,$3,$4)",
          [req.session.ctCompanyId, won_load_id, lat, lng]
        );
      } finally { await p.end(); }
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/won-loads/:id/location", ctAuth, async (req: any, res: any) => {
    if (!LOCATION_SHARING_ENABLED) return res.json(null);
    try {
      const p = ctPool();
      const r = await p.query(
        "SELECT lat, lng, updated_at FROM ct_location_updates WHERE won_load_id=$1 AND company_id=$2 ORDER BY updated_at DESC LIMIT 1",
        [req.params.id, req.session.ctCompanyId]
      );
      await p.end();
      res.json(r.rows[0] || null);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Broker views carrier location for a load post (looks up by source_load_id)
  // Tenant-scoped: only the broker who owns the load post may read its carrier location.
  app.get("/api/hv/loads/:loadPostId/location", hvAuth, async (req: any, res: any) => {
    if (!LOCATION_SHARING_ENABLED) return res.json(null);
    try {
      // Verify the load post belongs to this broker's company first (prevents cross-tenant IDOR).
      const hvP = hvPool();
      let owns = false;
      try {
        const own = await hvP.query(
          "SELECT 1 FROM hv_load_posts WHERE id=$1 AND company_id=$2",
          [req.params.loadPostId, req.session.hvCompanyId]
        );
        owns = own.rows.length > 0;
      } finally { await hvP.end(); }
      if (!owns) return res.status(404).json({ error: "Load not found" });

      const p = ctPool();
      const r = await p.query(
        `SELECT lu.lat, lu.lng, lu.updated_at FROM ct_location_updates lu
         JOIN ct_won_loads wl ON wl.id = lu.won_load_id
         WHERE wl.source_load_id=$1 ORDER BY lu.updated_at DESC LIMIT 1`,
        [req.params.loadPostId]
      );
      await p.end();
      res.json(r.rows[0] || null);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Broker views inspection photos for a load post
  app.get("/api/hv/loads/:loadPostId/inspection-photos", hvAuth, async (req: any, res: any) => {
    try {
      const { type } = req.query;
      const p = ctPool();
      const r = await p.query(
        `SELECT ip.id, ip.type, ip.filename, ip.photo_data, ip.created_at FROM ct_inspection_photos ip
         JOIN ct_won_loads wl ON wl.id = ip.won_load_id
         WHERE wl.source_load_id=$1` + (type ? " AND ip.type=$2" : "") + " ORDER BY ip.created_at ASC",
        type ? [req.params.loadPostId, type] : [req.params.loadPostId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Accounting ───────────────────────────────────────────────────
  app.get("/api/ct/accounting", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(
        `SELECT a.*, t.year as truck_year, t.make as truck_make, t.model as truck_model, t.license_plate
         FROM ct_accounting a
         LEFT JOIN ct_trucks t ON t.id = a.truck_id
         WHERE a.company_id=$1 ORDER BY a.date DESC, a.created_at DESC`,
        [req.session.ctCompanyId]
      );
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/accounting", ctAuth, async (req: any, res: any) => {
    try {
      const { type, category, amount, description, date, truck_id, reference_id } = req.body;
      if (!type || !amount) return res.status(400).json({ error: "type and amount required" });
      const p = ctPool();
      const r = await p.query(
        "INSERT INTO ct_accounting (company_id, type, category, amount, description, date, truck_id, reference_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
        [req.session.ctCompanyId, type, category || null, amount, description || null, date || null, truck_id || null, reference_id || null]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/accounting/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_accounting WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Runs ─────────────────────────────────────────────────────────
  app.get("/api/ct/runs", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const runs = await p.query(`SELECT * FROM ct_runs WHERE company_id=$1 ORDER BY created_at DESC`, [req.session.ctCompanyId]);
      const orders = await p.query(`SELECT wl.*, t.make as truck_make, t.model as truck_model, t.license_plate, d.name as driver_name
        FROM ct_won_loads wl
        LEFT JOIN ct_trucks t ON t.id=wl.truck_id
        LEFT JOIN ct_drivers d ON d.id=wl.driver_id
        WHERE wl.company_id=$1 AND wl.run_id IS NOT NULL`, [req.session.ctCompanyId]);
      await p.end();
      const byRun: Record<number, any[]> = {};
      for (const o of orders.rows) { if (!byRun[o.run_id]) byRun[o.run_id] = []; byRun[o.run_id].push(o); }
      res.json(runs.rows.map(r => ({ ...r, orders: byRun[r.id] || [] })));
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/runs", ctAuth, async (req: any, res: any) => {
    try {
      const { name, notes } = req.body;
      if (!name) return res.status(400).json({ error: "name required" });
      const p = ctPool();
      const r = await p.query("INSERT INTO ct_runs (company_id, name, notes) VALUES ($1,$2,$3) RETURNING *", [req.session.ctCompanyId, name, notes || null]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/ct/runs/:id", ctAuth, async (req: any, res: any) => {
    try {
      const { name, status, notes } = req.body;
      const p = ctPool();
      const r = await p.query("UPDATE ct_runs SET name=COALESCE($1,name), status=COALESCE($2,status), notes=COALESCE($3,notes) WHERE id=$4 AND company_id=$5 RETURNING *",
        [name || null, status || null, notes !== undefined ? notes : null, req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/runs/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("UPDATE ct_won_loads SET run_id=NULL WHERE run_id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.query("DELETE FROM ct_runs WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/runs/:id/orders/:orderId", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("UPDATE ct_won_loads SET run_id=$1 WHERE id=$2 AND company_id=$3", [req.params.id, req.params.orderId, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/runs/:id/orders/:orderId", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("UPDATE ct_won_loads SET run_id=NULL WHERE id=$1 AND run_id=$2 AND company_id=$3", [req.params.orderId, req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Order Payments ────────────────────────────────────────────────
  app.get("/api/ct/won-loads/:id/payments", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT * FROM ct_order_payments WHERE won_load_id=$1 AND company_id=$2 ORDER BY created_at DESC", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/ct/won-loads/:id/payments", ctAuth, async (req: any, res: any) => {
    try {
      const { amount, payment_method, payment_date, reference, notes, is_fully_paid } = req.body;
      if (!amount) return res.status(400).json({ error: "amount required" });
      const p = ctPool();
      const r = await p.query(
        "INSERT INTO ct_order_payments (company_id, won_load_id, amount, payment_method, payment_date, reference, notes, is_fully_paid) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *",
        [req.session.ctCompanyId, req.params.id, amount, payment_method || null, payment_date || null, reference || null, notes || null, is_fully_paid || false]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/payments/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_order_payments WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── CT All-payments listing (for payments dashboard) ─────────────────────────
  app.get("/api/ct/payments", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const r = await p.query(`
        SELECT op.*, wl.order_number, wl.broker_company, wl.carrier_amount,
          wl.origin_city, wl.origin_state, wl.dest_city, wl.dest_state,
          wl.vehicle_year, wl.vehicle_make, wl.vehicle_model, wl.status as load_status
        FROM ct_order_payments op
        JOIN ct_won_loads wl ON wl.id = op.won_load_id
        WHERE op.company_id=$1
        ORDER BY op.payment_date DESC NULLS LAST, op.created_at DESC`, [cid]);
      const totals = await p.query(`
        SELECT
          COALESCE(SUM(amount),0) as total_received,
          COUNT(*) as count,
          COALESCE(SUM(amount) FILTER (WHERE payment_method='cash'),0) as cash_total,
          COALESCE(SUM(amount) FILTER (WHERE payment_method='zelle'),0) as zelle_total,
          COALESCE(SUM(amount) FILTER (WHERE payment_method='wire'),0) as wire_total,
          COALESCE(SUM(amount) FILTER (WHERE payment_method='roadsync'),0) as roadsync_total
        FROM ct_order_payments WHERE company_id=$1`, [cid]);
      await p.end();
      res.json({ payments: r.rows, totals: totals.rows[0] });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ──────────── CT EXTENDED FEATURES ──────────────────────────────────────────

  // ── Compliance Docs ──────────────────────────────────────────────────────────
  app.get("/api/ct/compliance-docs", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT id,doc_type,doc_name,file_name,expiry_date,status,notes,created_at FROM ct_compliance_docs WHERE company_id=$1 ORDER BY created_at DESC", [req.session.ctCompanyId]);
      await p.end(); res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.post("/api/ct/compliance-docs", ctAuth, async (req: any, res: any) => {
    try {
      const { doc_type, doc_name, file_data, file_name, expiry_date, notes } = req.body;
      const p = ctPool();
      const expiryStatus = expiry_date ? (new Date(expiry_date) < new Date() ? 'expired' : (new Date(expiry_date) < new Date(Date.now() + 30*24*60*60*1000) ? 'expiring_soon' : 'valid')) : 'valid';
      const r = await p.query("INSERT INTO ct_compliance_docs (company_id,doc_type,doc_name,file_data,file_name,expiry_date,status,notes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id,doc_type,doc_name,file_name,expiry_date,status,notes,created_at",
        [req.session.ctCompanyId, doc_type, doc_name, file_data||null, file_name||null, expiry_date||null, expiryStatus, notes||null]);
      await p.end(); res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.get("/api/ct/compliance-docs/:id/file", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT file_data,file_name FROM ct_compliance_docs WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end();
      if (!r.rows.length || !r.rows[0].file_data) return res.status(404).json({ error: "Not found" });
      res.json({ file_data: r.rows[0].file_data, file_name: r.rows[0].file_name });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.delete("/api/ct/compliance-docs/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("DELETE FROM ct_compliance_docs WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end(); res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Notifications ─────────────────────────────────────────────────────────────
  app.get("/api/ct/notifications", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT * FROM ct_notifications WHERE company_id=$1 ORDER BY created_at DESC LIMIT 50", [req.session.ctCompanyId]);
      const unread = r.rows.filter((n: any) => !n.is_read).length;
      await p.end(); res.json({ notifications: r.rows, unread });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.put("/api/ct/notifications/mark-all-read", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("UPDATE ct_notifications SET is_read=TRUE WHERE company_id=$1", [req.session.ctCompanyId]);
      await p.end(); res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.put("/api/ct/notifications/:id/read", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      await p.query("UPDATE ct_notifications SET is_read=TRUE WHERE id=$1 AND company_id=$2", [req.params.id, req.session.ctCompanyId]);
      await p.end(); res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Load Messages (broker ↔ carrier per load) ─────────────────────────────────
  app.get("/api/ct/won-loads/:id/messages", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT * FROM ct_load_messages WHERE won_load_id=$1 AND company_id=$2 ORDER BY created_at ASC", [req.params.id, req.session.ctCompanyId]);
      await p.end(); res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.post("/api/ct/won-loads/:id/messages", ctAuth, async (req: any, res: any) => {
    try {
      const { message } = req.body;
      if (!message?.trim()) return res.status(400).json({ error: "Message required" });
      const p = ctPool();
      const user = await p.query("SELECT u.name, c.name as company FROM ct_users u JOIN ct_companies c ON c.id=u.company_id WHERE u.id=$1", [req.session.ctUserId]);
      const u = user.rows[0] || { name: "Carrier", company: "Carrier" };
      const r = await p.query("INSERT INTO ct_load_messages (won_load_id,company_id,sender_type,sender_name,sender_company,message) VALUES ($1,$2,'carrier',$3,$4,$5) RETURNING *",
        [req.params.id, req.session.ctCompanyId, u.name, u.company, message.trim()]);
      await p.end(); res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Earnings / Revenue Dashboard ─────────────────────────────────────────────
  app.get("/api/ct/earnings/summary", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const r = await p.query(`
        SELECT
          COUNT(*) FILTER (WHERE status='delivered' OR status='invoiced' OR status='paid') as delivered_count,
          COALESCE(SUM(carrier_amount) FILTER (WHERE status='delivered' OR status='invoiced' OR status='paid'), 0) as total_earned,
          COALESCE(SUM(carrier_amount) FILTER (WHERE status='in_transit' OR status='assigned'), 0) as in_transit_total,
          COALESCE(SUM(carrier_amount) FILTER (WHERE status='paid'), 0) as total_paid,
          COUNT(*) FILTER (WHERE status='in_transit') as active_count,
          COALESCE(SUM(carrier_amount) FILTER (WHERE DATE_TRUNC('month', COALESCE(delivered_at,created_at)) = DATE_TRUNC('month', NOW()) AND (status='delivered' OR status='invoiced' OR status='paid')), 0) as mtd_earned,
          COALESCE(SUM(carrier_amount) FILTER (WHERE DATE_TRUNC('year', COALESCE(delivered_at,created_at)) = DATE_TRUNC('year', NOW()) AND (status='delivered' OR status='invoiced' OR status='paid')), 0) as ytd_earned
        FROM ct_won_loads WHERE company_id=$1`, [cid]);
      const monthly = await p.query(`
        SELECT TO_CHAR(DATE_TRUNC('month', COALESCE(delivered_at, created_at)), 'Mon YYYY') as month,
          DATE_TRUNC('month', COALESCE(delivered_at, created_at)) as month_dt,
          COUNT(*) as loads, COALESCE(SUM(carrier_amount), 0) as revenue
        FROM ct_won_loads WHERE company_id=$1 AND (status='delivered' OR status='invoiced' OR status='paid')
        GROUP BY month_dt, month ORDER BY month_dt DESC LIMIT 12`, [cid]);
      await p.end();
      res.json({ summary: r.rows[0], monthly: monthly.rows.reverse() });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });
  app.get("/api/ct/earnings/loads", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const { from, to, status } = req.query as any;
      let where = "company_id=$1";
      const params: any[] = [cid];
      if (from) { params.push(from); where += ` AND COALESCE(delivered_at,created_at) >= $${params.length}`; }
      if (to) { params.push(to); where += ` AND COALESCE(delivered_at,created_at) <= $${params.length}`; }
      if (status) { params.push(status); where += ` AND status=$${params.length}`; }
      const r = await p.query(`SELECT id,order_number,origin_city,origin_state,dest_city,dest_state,vehicle_year,vehicle_make,vehicle_model,
        carrier_amount,status,picked_up_at,delivered_at,created_at,carrier_payment_terms FROM ct_won_loads WHERE ${where} ORDER BY created_at DESC`, params);
      await p.end(); res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Expense Reports (Fuel + Tolls across all trucks) ─────────────────────────
  app.get("/api/ct/expenses/summary", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const { from, to } = req.query as any;
      const dateFilter = (field: string) => {
        let f = `t.company_id=$1`;
        if (from) f += ` AND ${field} >= '${from}'`;
        if (to) f += ` AND ${field} <= '${to}'`;
        return f;
      };
      const fuel = await p.query(`SELECT f.id,f.truck_id,t.name as truck_name,f.gallons,f.cost,f.odometer,f.fuel_date,f.location FROM ct_truck_fuel f JOIN ct_trucks t ON t.id=f.truck_id WHERE ${dateFilter('f.fuel_date')} ORDER BY f.fuel_date DESC`, [cid]);
      const tolls = await p.query(`SELECT tl.id,tl.truck_id,t.name as truck_name,tl.amount,tl.toll_date,tl.location,tl.notes FROM ct_truck_tolls tl JOIN ct_trucks t ON t.id=tl.truck_id WHERE ${dateFilter('tl.toll_date')} ORDER BY tl.toll_date DESC`, [cid]);
      const fuelTotal = fuel.rows.reduce((s: number, r: any) => s + Number(r.cost || 0), 0);
      const tollsTotal = tolls.rows.reduce((s: number, r: any) => s + Number(r.amount || 0), 0);
      await p.end();
      res.json({ fuel: fuel.rows, tolls: tolls.rows, fuel_total: fuelTotal, tolls_total: tollsTotal, total: fuelTotal + tollsTotal });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Performance / Carrier Ratings ────────────────────────────────────────────
  app.get("/api/ct/performance", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const co = await p.query("SELECT mc FROM ct_companies WHERE id=$1", [cid]);
      const mc = co.rows[0]?.mc;
      await p.end();
      if (!mc) return res.json({ ratings: null, stats: null });
      // Pull from HV side using shared pool
      const { Pool } = await import("pg");
      const hvp = new Pool({ connectionString: process.env.DATABASE_URL });
      const ratings = await hvp.query(`SELECT rating_on_time_pickup,rating_on_time_delivery,rating_damage_free,rating_communication,name FROM hv_carriers WHERE mc=$1 LIMIT 1`, [mc]);
      const wonStats = await p.query("SELECT COUNT(*) as total_loads, COUNT(*) FILTER (WHERE status='delivered' OR status='paid' OR status='invoiced') as completed_loads, COUNT(*) FILTER (WHERE status='in_transit') as active_loads, AVG(EXTRACT(EPOCH FROM (delivered_at - picked_up_at))/3600) FILTER (WHERE delivered_at IS NOT NULL AND picked_up_at IS NOT NULL) as avg_transit_hours FROM ct_won_loads WHERE company_id=$1", [cid]);
      await hvp.end();
      res.json({ ratings: ratings.rows[0] || null, stats: wonStats.rows[0] });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Invoice generation ────────────────────────────────────────────────────────
  app.get("/api/ct/won-loads/:id/invoice", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const r = await p.query(`
        SELECT w.*, c.name as company_name, c.mc, c.dot, c.phone as company_phone, c.email as company_email,
          c.address as company_address, c.city as company_city, c.state as company_state,
          dr.name as driver_name, tr.name as truck_name, tr.plate
        FROM ct_won_loads w
        JOIN ct_companies c ON c.id=w.company_id
        LEFT JOIN ct_drivers dr ON dr.id=w.driver_id
        LEFT JOIN ct_trucks tr ON tr.id=w.truck_id
        WHERE w.id=$1 AND w.company_id=$2`, [req.params.id, cid]);
      await p.end();
      if (!r.rows.length) return res.status(404).json({ error: "Load not found" });
      const load = r.rows[0];
      const invoiceNum = `INV-${String(load.id).padStart(6, '0')}`;
      res.json({ ...load, invoice_number: invoiceNum, invoice_date: new Date().toISOString() });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Payment visibility — expose roadsync status for a won load ────────────────
  app.get("/api/ct/won-loads/:id/payment-status", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const wl = await p.query("SELECT source_load_id, carrier_payment_terms, carrier_amount FROM ct_won_loads WHERE id=$1 AND company_id=$2", [req.params.id, cid]);
      await p.end();
      if (!wl.rows.length) return res.status(404).json({ error: "Not found" });
      const load = wl.rows[0];
      if (!load.source_load_id) return res.json({ payment_status: null, payment_method: null, payment_eta: null, amount: load.carrier_amount });
      const { Pool } = await import("pg");
      const hvp = new Pool({ connectionString: process.env.DATABASE_URL });
      const hv = await hvp.query(`SELECT o.roadsync_payment_status, o.roadsync_payment_method, o.roadsync_payment_eta, o.roadsync_amount, o.carrier_payment_terms FROM hv_orders o JOIN hv_load_posts lp ON lp.order_id=o.id WHERE lp.id=$1 LIMIT 1`, [load.source_load_id]);
      await hvp.end();
      const row = hv.rows[0] || {};
      res.json({ payment_status: row.roadsync_payment_status || null, payment_method: row.roadsync_payment_method || null, payment_eta: row.roadsync_payment_eta || null, amount: row.roadsync_amount || load.carrier_amount, payment_terms: row.carrier_payment_terms || load.carrier_payment_terms });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════════════════
  // ── Carrier Dashboard ────────────────────────────────────────────────────
  // ════════════════════════════════════════════════════════════════════════
  app.get("/api/ct/dashboard", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const to = (req.query.to as string) || new Date().toISOString().slice(0, 10);
      const from = (req.query.from as string) || (() => {
        const d = new Date(); d.setDate(d.getDate() - 30);
        return d.toISOString().slice(0, 10);
      })();
      // Inclusive end-of-day for the upper bound
      const toEnd = `${to} 23:59:59`;

      // Bids placed
      const bidsR = await p.query(
        `SELECT COUNT(*) as c FROM ct_load_bids WHERE company_id=$1 AND created_at BETWEEN $2 AND $3`,
        [cid, from, toEnd]);
      const bidsPlaced = Number(bidsR.rows[0]?.c || 0);

      // Bids accepted (used for win-rate)
      const acceptedR = await p.query(
        `SELECT COUNT(*) as c FROM ct_load_bids WHERE company_id=$1 AND status='accepted' AND created_at BETWEEN $2 AND $3`,
        [cid, from, toEnd]);
      const bidsAccepted = Number(acceptedR.rows[0]?.c || 0);

      // Jobs won (any won load created in range — covers both bid-won and manually-added)
      const jobsR = await p.query(
        `SELECT COUNT(*) as c FROM ct_won_loads WHERE company_id=$1 AND created_at BETWEEN $2 AND $3`,
        [cid, from, toEnd]);
      const jobsWon = Number(jobsR.rows[0]?.c || 0);

      const winRate = bidsPlaced > 0 ? (bidsAccepted / bidsPlaced) * 100 : 0;

      // Revenue earned (delivered/invoiced/paid carrier_amount in range)
      const revR = await p.query(
        `SELECT COALESCE(SUM(carrier_amount), 0) as r FROM ct_won_loads
         WHERE company_id=$1 AND status IN ('delivered','invoiced','paid')
           AND COALESCE(delivered_at, created_at) BETWEEN $2 AND $3`,
        [cid, from, toEnd]);
      const revenueEarned = Number(revR.rows[0]?.r || 0);

      // Fuel spending (ct_fuel_entries — uses created_at for date range)
      const fuelR = await p.query(
        `SELECT COALESCE(SUM(amount_usd), 0) as f FROM ct_fuel_entries
         WHERE company_id=$1 AND created_at BETWEEN $2 AND $3`,
        [cid, from, toEnd]);
      const fuelSpending = Number(fuelR.rows[0]?.f || 0);

      // Toll spending (ct_truck_tolls — uses toll_date if set, fallback to created_at)
      const tollR = await p.query(
        `SELECT COALESCE(SUM(amount), 0) as t FROM ct_truck_tolls
         WHERE company_id=$1 AND COALESCE(toll_date::timestamp, created_at) BETWEEN $2 AND $3`,
        [cid, from, toEnd]);
      const tollSpending = Number(tollR.rows[0]?.t || 0);

      // Fleet totals
      const trucksR  = await p.query(`SELECT COUNT(*) as c FROM ct_trucks  WHERE company_id=$1`, [cid]);
      const driversR = await p.query(`SELECT COUNT(*) as c FROM ct_drivers WHERE company_id=$1`, [cid]);

      // Bids vs wins per day (sparkline series)
      const seriesR = await p.query(
        `WITH days AS (
           SELECT generate_series($2::date, $3::date, '1 day'::interval)::date AS day
         ),
         placed AS (
           SELECT created_at::date AS day, COUNT(*) AS placed
           FROM ct_load_bids WHERE company_id=$1 AND created_at BETWEEN $2 AND $4
           GROUP BY day
         ),
         won AS (
           SELECT created_at::date AS day, COUNT(*) AS won
           FROM ct_won_loads WHERE company_id=$1 AND created_at BETWEEN $2 AND $4
           GROUP BY day
         )
         SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
                COALESCE(p.placed, 0)::int AS placed,
                COALESCE(w.won,    0)::int AS won
         FROM days d
         LEFT JOIN placed p ON p.day = d.day
         LEFT JOIN won w ON w.day = d.day
         ORDER BY d.day`,
        [cid, from, to, toEnd]);

      // Recent bids (last 6)
      const recentBidsR = await p.query(
        `SELECT b.id, b.proposed_amount AS amount, b.status, b.created_at,
           lp.id AS load_post_id,
           COALESCE(o.pickup_city,  l.pickup_city)  AS origin_city,
           COALESCE(o.pickup_state, l.pickup_state) AS origin_state,
           COALESCE(o.dropoff_city, l.dropoff_city) AS dest_city,
           COALESCE(o.dropoff_state,l.dropoff_state) AS dest_state,
           hc.name AS broker_company
         FROM ct_load_bids b
         LEFT JOIN hv_load_posts lp ON lp.id = b.load_post_id
         LEFT JOIN hv_orders o ON o.id = lp.order_id
         LEFT JOIN hv_leads  l ON l.id = lp.lead_id
         LEFT JOIN hv_companies hc ON hc.id = lp.company_id
         WHERE b.company_id=$1
         ORDER BY b.created_at DESC LIMIT 6`,
        [cid]);

      // Recent won loads (last 6)
      const recentLoadsR = await p.query(
        `SELECT id, external_load_id AS order_number, origin_city, origin_state, dest_city, dest_state,
                COALESCE(carrier_amount, amount) AS carrier_amount, status, created_at
         FROM ct_won_loads WHERE company_id=$1
         ORDER BY created_at DESC LIMIT 6`,
        [cid]);

      // Top lanes by revenue (delivered+ in range)
      const lanesR = await p.query(
        `SELECT origin_city || ', ' || origin_state AS origin,
                dest_city   || ', ' || dest_state   AS dest,
                COUNT(*)::int AS count,
                COALESCE(SUM(carrier_amount), 0) AS revenue
         FROM ct_won_loads
         WHERE company_id=$1 AND status IN ('delivered','invoiced','paid')
           AND COALESCE(delivered_at, created_at) BETWEEN $2 AND $3
           AND origin_city IS NOT NULL AND dest_city IS NOT NULL
         GROUP BY origin, dest
         ORDER BY revenue DESC LIMIT 5`,
        [cid, from, toEnd]);

      await p.end();

      res.json({
        range: { from, to },
        bidsPlaced,
        jobsWon,
        winRate,
        revenueEarned,
        fuelSpending,
        tollSpending,
        totalTrucks:  Number(trucksR.rows[0]?.c  || 0),
        totalDrivers: Number(driversR.rows[0]?.c || 0),
        bidsByDay: seriesR.rows,
        recentBids: recentBidsR.rows,
        recentLoads: recentLoadsR.rows,
        topLanes: lanesR.rows.map((l: any) => ({ ...l, revenue: Number(l.revenue) })),
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════════════════
  // ── Carrier Load Alerts (saved searches with notifications) ──────────────
  // ════════════════════════════════════════════════════════════════════════

  // Helper: run match-finding pass for a company across active, non-expired alerts.
  // Inserts new matches (load_post_id × alert_id) into ct_load_alert_matches with
  // ON CONFLICT DO NOTHING so each match is recorded exactly once.
  async function findAlertMatches(p: any, companyId: number, alertId?: number) {
    const params: any[] = [companyId];
    let alertFilter = "";
    if (alertId) { params.push(alertId); alertFilter = ` AND a.id = $${params.length}`; }

    const inserted = await p.query(
      `WITH alerts AS (
         SELECT * FROM ct_load_alerts
         WHERE company_id=$1 AND active=TRUE
           AND (expires_at IS NULL OR expires_at > NOW())
           ${alertFilter}
       ),
       posts AS (
         SELECT lp.id AS load_post_id, lp.total_amount,
           COALESCE(o.pickup_city,  l.pickup_city)  AS o_city,
           COALESCE(o.pickup_state, l.pickup_state) AS o_state,
           COALESCE(o.pickup_zip,   l.pickup_zip)   AS o_zip,
           COALESCE(o.dropoff_city, l.dropoff_city) AS d_city,
           COALESCE(o.dropoff_state,l.dropoff_state) AS d_state,
           COALESCE(o.dropoff_zip,  l.dropoff_zip)  AS d_zip,
           lp.target
         FROM hv_load_posts lp
         LEFT JOIN hv_orders o ON o.id = lp.order_id
         LEFT JOIN hv_leads  l ON l.id = lp.lead_id
         WHERE lp.status = 'active'
       ),
       cand AS (
         SELECT a.id AS alert_id, a.company_id, p.load_post_id
         FROM alerts a
         CROSS JOIN posts p
         WHERE
           (a.origin_city  IS NULL OR a.origin_city  = '' OR LOWER(a.origin_city)  = LOWER(p.o_city))
           AND (a.origin_state IS NULL OR a.origin_state = '' OR UPPER(a.origin_state) = UPPER(p.o_state))
           AND (a.origin_zip   IS NULL OR a.origin_zip   = '' OR a.origin_zip = p.o_zip)
           AND (a.dest_city  IS NULL OR a.dest_city  = '' OR LOWER(a.dest_city)  = LOWER(p.d_city))
           AND (a.dest_state IS NULL OR a.dest_state = '' OR UPPER(a.dest_state) = UPPER(p.d_state))
           AND (a.dest_zip   IS NULL OR a.dest_zip   = '' OR a.dest_zip = p.d_zip)
           AND (a.min_payout IS NULL OR p.total_amount IS NULL OR p.total_amount >= a.min_payout)
       )
       INSERT INTO ct_load_alert_matches (alert_id, company_id, load_post_id, matched_at, seen, dismissed)
       SELECT alert_id, company_id, load_post_id, NOW(), FALSE, FALSE FROM cand
       ON CONFLICT (alert_id, load_post_id) DO NOTHING
       RETURNING id, alert_id`,
      params);

    if (inserted.rows.length > 0) {
      // Update each touched alert's match_count + last_match_at
      const touchedAlertIds = Array.from(new Set(inserted.rows.map((r: any) => r.alert_id)));
      await p.query(
        `UPDATE ct_load_alerts SET last_match_at=NOW(),
           match_count = (SELECT COUNT(*) FROM ct_load_alert_matches WHERE alert_id = ct_load_alerts.id AND dismissed=FALSE)
         WHERE id = ANY($1::int[])`,
        [touchedAlertIds]);
    }
    return inserted.rows.length;
  }

  app.get("/api/ct/alerts", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      // Fold in current undismissed/unseen counts so the UI doesn't have to re-query
      const r = await p.query(
        `SELECT a.*,
           COALESCE((SELECT COUNT(*) FROM ct_load_alert_matches m WHERE m.alert_id=a.id AND m.dismissed=FALSE), 0)::int AS match_count,
           COALESCE((SELECT COUNT(*) FROM ct_load_alert_matches m WHERE m.alert_id=a.id AND m.dismissed=FALSE AND m.seen=FALSE), 0)::int AS unseen_matches
         FROM ct_load_alerts a WHERE a.company_id=$1 ORDER BY a.created_at DESC`,
        [cid]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  /** Normalize + validate alert payload. Returns {error} or {data}. */
  function _validateAlertBody(raw: any, isCreate: boolean) {
    if (!raw || typeof raw !== "object") return { error: "Invalid body" };
    const out: Record<string, any> = {};
    const str = (v: any, max = 200) => {
      if (v === undefined || v === null || v === "") return null;
      if (typeof v !== "string") return undefined;
      const t = v.trim(); return t.length > max ? t.slice(0, max) : t;
    };
    const num = (v: any, min: number, max: number) => {
      if (v === undefined || v === null || v === "") return null;
      const n = Number(v);
      if (!isFinite(n) || n < min || n > max) return undefined;
      return n;
    };
    const bool = (v: any) => {
      if (v === undefined) return undefined;
      if (typeof v === "boolean") return v;
      if (v === "true") return true; if (v === "false") return false;
      return undefined;
    };
    const date = (v: any) => {
      if (v === undefined || v === null || v === "") return null;
      const d = new Date(v); if (isNaN(d.getTime())) return undefined;
      return d.toISOString();
    };
    const state = (v: any) => {
      const s = str(v, 2); if (s === undefined) return undefined;
      return s ? s.toUpperCase().slice(0, 2) : null;
    };
    const fieldDefs: Record<string, () => any> = {
      name:            () => str(raw.name, 120),
      origin_city:     () => str(raw.origin_city, 120),
      origin_state:    () => state(raw.origin_state),
      origin_zip:      () => str(raw.origin_zip, 10),
      origin_lat:      () => num(raw.origin_lat, -90, 90),
      origin_lng:      () => num(raw.origin_lng, -180, 180),
      dest_city:       () => str(raw.dest_city, 120),
      dest_state:      () => state(raw.dest_state),
      dest_zip:        () => str(raw.dest_zip, 10),
      dest_lat:        () => num(raw.dest_lat, -90, 90),
      dest_lng:        () => num(raw.dest_lng, -180, 180),
      max_distance_mi: () => num(raw.max_distance_mi, 0, 10000),
      min_payout:      () => num(raw.min_payout, 0, 1_000_000),
      vehicle_type:    () => str(raw.vehicle_type, 60),
      expires_at:      () => date(raw.expires_at),
      active:          () => bool(raw.active),
    };
    for (const [k, fn] of Object.entries(fieldDefs)) {
      if (k in raw) { const v = fn(); if (v === undefined) return { error: `Invalid ${k}` }; out[k] = v; }
    }
    if (isCreate) {
      if (!out.name || (typeof out.name === "string" && out.name.length === 0))
        return { error: "name is required" };
      if (!(out.origin_city || out.origin_state || out.origin_zip) &&
          !(out.dest_city   || out.dest_state   || out.dest_zip))
        return { error: "Specify at least one origin or destination filter" };
    }
    return { data: out };
  }

  app.post("/api/ct/alerts", ctAuth, async (req: any, res: any) => {
    try {
      const v = _validateAlertBody(req.body, true);
      if (v.error) return res.status(400).json({ error: v.error });
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const uid = req.session.ctUserId;
      const b = v.data || {};
      const r = await p.query(
        `INSERT INTO ct_load_alerts (company_id, user_id, name, origin_city, origin_state, origin_zip,
            origin_lat, origin_lng, dest_city, dest_state, dest_zip, dest_lat, dest_lng,
            max_distance_mi, min_payout, vehicle_type, expires_at, active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,COALESCE($18,TRUE)) RETURNING *`,
        [cid, uid, b.name || null, b.origin_city || null, (b.origin_state || "").toUpperCase() || null, b.origin_zip || null,
         b.origin_lat || null, b.origin_lng || null, b.dest_city || null, (b.dest_state || "").toUpperCase() || null, b.dest_zip || null,
         b.dest_lat || null, b.dest_lng || null, b.max_distance_mi || null, b.min_payout || null,
         b.vehicle_type || null, b.expires_at || null, b.active]);
      // Run an initial match pass for the new alert
      await findAlertMatches(p, cid, r.rows[0].id).catch(() => {});
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/ct/alerts/:id", ctAuth, async (req: any, res: any) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: "Invalid id" });
      const v = _validateAlertBody(req.body, false);
      if (v.error) return res.status(400).json({ error: v.error });
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      const sets: string[] = []; const vals: any[] = [];
      for (const [f, val] of Object.entries(v.data || {})) {
        vals.push(val);
        sets.push(`${f}=$${vals.length}`);
      }
      if (sets.length === 0) { await p.end(); return res.json({ ok: true }); }
      vals.push(id, cid);
      const r = await p.query(
        `UPDATE ct_load_alerts SET ${sets.join(", ")} WHERE id=$${vals.length - 1} AND company_id=$${vals.length} RETURNING *`,
        vals);
      await p.end();
      if (!r.rows.length) return res.status(404).json({ error: "Alert not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/ct/alerts/:id", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      await p.query("DELETE FROM ct_load_alert_matches WHERE alert_id=$1 AND company_id=$2", [req.params.id, cid]);
      await p.query("DELETE FROM ct_load_alerts        WHERE id=$1       AND company_id=$2", [req.params.id, cid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/alerts/matches", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      // Re-scan first so brand-new posts are picked up immediately
      await findAlertMatches(p, cid).catch(() => {});
      const r = await p.query(
        `SELECT m.id, m.alert_id, m.load_post_id, m.matched_at, m.seen,
           a.name AS alert_name,
           lp.total_amount AS amount, lp.payment_terms,
           COALESCE(o.pickup_city,  l.pickup_city)  AS origin_city,
           COALESCE(o.pickup_state, l.pickup_state) AS origin_state,
           COALESCE(o.dropoff_city, l.dropoff_city) AS dest_city,
           COALESCE(o.dropoff_state,l.dropoff_state) AS dest_state,
           lp.pickup_date  AS pickup_date,
           lp.dropoff_date AS dropoff_date,
           CASE WHEN lp.target='ratescout' THEN NULL ELSE hc.name END AS broker_company,
           COALESCE(
             (SELECT CONCAT(year,' ',make,' ',model) FROM hv_order_vehicles WHERE order_id=o.id ORDER BY id LIMIT 1),
             (SELECT CONCAT(year,' ',make,' ',model) FROM hv_lead_vehicles  WHERE lead_id=l.id  ORDER BY id LIMIT 1)
           ) AS vehicle_info
         FROM ct_load_alert_matches m
         JOIN ct_load_alerts a ON a.id = m.alert_id
         JOIN hv_load_posts lp ON lp.id = m.load_post_id
         LEFT JOIN hv_orders o ON o.id = lp.order_id
         LEFT JOIN hv_leads  l ON l.id = lp.lead_id
         LEFT JOIN hv_companies hc ON hc.id = lp.company_id
         WHERE m.company_id=$1 AND m.dismissed=FALSE
         ORDER BY m.matched_at DESC LIMIT 100`,
        [cid]);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/ct/alerts/unseen-count", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      // Cheap path: only count, no rescan (rescan happens on alerts/matches GET and on alert create)
      const r = await p.query(
        `SELECT COUNT(*)::int AS c FROM ct_load_alert_matches WHERE company_id=$1 AND seen=FALSE AND dismissed=FALSE`, [cid]);
      await p.end();
      res.json({ unseen: r.rows[0]?.c || 0 });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/ct/alerts/matches/mark-seen", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      await p.query(`UPDATE ct_load_alert_matches SET seen=TRUE WHERE company_id=$1 AND seen=FALSE`, [cid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/ct/alerts/matches/:id/dismiss", ctAuth, async (req: any, res: any) => {
    try {
      const p = ctPool();
      const cid = req.session.ctCompanyId;
      await p.query(`UPDATE ct_load_alert_matches SET dismissed=TRUE WHERE id=$1 AND company_id=$2`, [req.params.id, cid]);
      // Recompute counts on the parent alert
      await p.query(
        `UPDATE ct_load_alerts a SET match_count = (
            SELECT COUNT(*) FROM ct_load_alert_matches m WHERE m.alert_id=a.id AND m.dismissed=FALSE
          ) WHERE a.company_id=$1`,
        [cid]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Public BOL viewer (no auth) ──────────────────────────────────
  app.get("/api/bol/public/:token", async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query(`
        SELECT b.*, wl.origin_city, wl.origin_state, wl.origin_address, wl.origin_contact_name, wl.origin_contact_phone,
          wl.dest_city, wl.dest_state, wl.dest_address, wl.dest_contact_name, wl.dest_contact_phone,
          wl.vehicle_year, wl.vehicle_make, wl.vehicle_model, wl.vehicle_vin, wl.amount, wl.payment_terms,
          wl.broker_name, wl.broker_phone, wl.broker_email, wl.external_load_id,
          c.name as carrier_name, c.mc_number, c.dot_number, c.email as carrier_email, c.phone as carrier_phone
        FROM ct_bols b
        JOIN ct_won_loads wl ON wl.id = b.won_load_id
        JOIN ct_companies c ON c.id = b.company_id
        WHERE b.share_token=$1`, [req.params.token]);
      if (!r.rows.length) { await p.end(); return res.status(404).json({ error: "Not found" }); }
      const bol = r.rows[0];
      const damages = await p.query("SELECT * FROM ct_bol_damages WHERE bol_id=$1 ORDER BY created_at ASC", [bol.id]);
      const items = await p.query("SELECT * FROM ct_bol_items WHERE bol_id=$1 ORDER BY created_at ASC", [bol.id]);
      const photos = await p.query("SELECT id, type, filename, created_at FROM ct_inspection_photos WHERE won_load_id=$1 ORDER BY type, created_at ASC", [bol.won_load_id]);
      await p.end();
      res.json({ ...bol, damages: damages.rows, items: items.rows, photos: photos.rows });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get photo data for public BOL
  app.get("/api/bol/photo/:photoId", async (req: any, res: any) => {
    try {
      const p = ctPool();
      const r = await p.query("SELECT photo_data, filename FROM ct_inspection_photos WHERE id=$1", [req.params.photoId]);
      await p.end();
      if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════════════════════
  //  HLA — Haul.Vin Admin (Platform-wide Management)
  // ════════════════════════════════════════════════════════════════════════════
  const hlaPool = () => new Pool({ connectionString: process.env.DATABASE_URL });
  const FMCSA_KEY = "6eb18768b4f7956ebac74943af1cfdc8b9817c5c";

  const requireHlaAuth = (req: any, res: any, next: any) => {
    if (!req.session?.hlaAdminId) return res.status(401).json({ error: "Not authenticated" });
    next();
  };
  const requireHlaRole = (...roles: string[]) => (req: any, res: any, next: any) => {
    if (!req.session?.hlaAdminId) return res.status(401).json({ error: "Not authenticated" });
    if (!roles.includes(req.session.hlaAdminRole)) return res.status(403).json({ error: "Insufficient permissions" });
    next();
  };

  // Auth
  app.post("/api/hla/login", async (req, res) => {
    try {
      const { email, password } = req.body;
      const p = hlaPool();
      const r = await p.query("SELECT * FROM hla_admins WHERE email=$1 AND active=true LIMIT 1", [email]);
      await p.end();
      if (!r.rows[0]) return res.status(401).json({ error: "Invalid credentials" });
      const admin = r.rows[0];
      const ok = await (await import("bcryptjs")).default.compare(password, admin.password_hash);
      if (!ok) return res.status(401).json({ error: "Invalid credentials" });
      (req.session as any).hlaAdminId = admin.id;
      (req.session as any).hlaAdminRole = admin.role;
      (req.session as any).hlaAdminName = admin.name;
      res.json({ id: admin.id, email: admin.email, name: admin.name, role: admin.role });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hla/logout", (req, res) => {
    delete (req.session as any).hlaAdminId;
    delete (req.session as any).hlaAdminRole;
    delete (req.session as any).hlaAdminName;
    res.json({ ok: true });
  });

  app.get("/api/hla/me", requireHlaAuth, async (req: any, res) => {
    const p = hlaPool();
    const r = await p.query("SELECT id, email, name, role FROM hla_admins WHERE id=$1", [req.session.hlaAdminId]);
    await p.end();
    res.json(r.rows[0]);
  });

  // ── Notifications (computed feed) ─────────────────────────────────────────
  app.get("/api/hla/notifications", requireHlaAuth, async (req: any, res) => {
    const p = hlaPool();
    try {
      const lastReadIso: string | null = req.session.hlaNotifLastReadAt || null;
      const lastRead = lastReadIso ? new Date(lastReadIso) : new Date(0);

      const [newHvR, newCtR] = await Promise.all([
        p.query(
          `SELECT id, name, created_at FROM hv_companies
           WHERE created_at >= NOW() - INTERVAL '14 days'
           ORDER BY created_at DESC LIMIT 20`
        ),
        p.query(
          `SELECT id, name, created_at FROM ct_companies
           WHERE created_at >= NOW() - INTERVAL '14 days'
           ORDER BY created_at DESC LIMIT 20`
        ),
      ]);

      const items = [
        ...newHvR.rows.map((row: any) => ({
          id: `hv-${row.id}`,
          title: `New broker signup: ${row.name}`,
          body: "Review in Platform Users → Brokers.",
          href: `/HLA/users`,
          createdAt: row.created_at,
          read: row.created_at ? new Date(row.created_at) <= lastRead : true,
        })),
        ...newCtR.rows.map((row: any) => ({
          id: `ct-${row.id}`,
          title: `New carrier signup: ${row.name}`,
          body: "Review in Platform Users → Carriers.",
          href: `/HLA/users`,
          createdAt: row.created_at,
          read: row.created_at ? new Date(row.created_at) <= lastRead : true,
        })),
      ].sort((a, b) =>
        new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      const unread = items.filter((i: any) => !i.read).length;

      res.json({ items, unread, byPipeline: {} });
    } catch (err: any) {
      res.status(500).json({ error: err.message });
    } finally {
      await p.end();
    }
  });
  app.put("/api/hla/notifications/mark-all-read", requireHlaAuth, async (req: any, res) => {
    req.session.hlaNotifLastReadAt = new Date().toISOString();
    res.json({ ok: true });
  });

  // Admin user management (super_admin only)
  app.get("/api/hla/admins", requireHlaRole("super_admin"), async (_req, res) => {
    const p = hlaPool();
    const r = await p.query("SELECT id, email, name, role, active, created_at FROM hla_admins ORDER BY created_at DESC");
    await p.end();
    res.json(r.rows);
  });

  app.post("/api/hla/admins", requireHlaRole("super_admin"), async (req, res) => {
    try {
      const { email, password, name, role } = req.body;
      const hash = await (await import("bcryptjs")).default.hash(password, 10);
      const p = hlaPool();
      const r = await p.query(
        "INSERT INTO hla_admins (email, password_hash, name, role) VALUES ($1,$2,$3,$4) RETURNING id, email, name, role, active",
        [email, hash, name, role]
      );
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/hla/admins/:id", requireHlaRole("super_admin"), async (req, res) => {
    try {
      const { name, role, active, password } = req.body;
      const p = hlaPool();
      if (password) {
        const hash = await (await import("bcryptjs")).default.hash(password, 10);
        await p.query("UPDATE hla_admins SET name=$1, role=$2, active=$3, password_hash=$4 WHERE id=$5",
          [name, role, active, hash, req.params.id]);
      } else {
        await p.query("UPDATE hla_admins SET name=$1, role=$2, active=$3 WHERE id=$4",
          [name, role, active, req.params.id]);
      }
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // FMCSA proxy
  const fmcsaCache = new Map<string, { ts: number; data: any }>();
  const fmcsaLookup = async (dot: string) => {
    if (!dot) return null;
    const k = `dot:${dot}`;
    const cached = fmcsaCache.get(k);
    if (cached && Date.now() - cached.ts < 6 * 60 * 60 * 1000) return cached.data;
    try {
      const r = await fetch(`https://mobile.fmcsa.dot.gov/qc/services/carriers/${dot}?webKey=${FMCSA_KEY}`);
      const j: any = await r.json();
      const data = j?.content?.carrier || null;
      fmcsaCache.set(k, { ts: Date.now(), data });
      return data;
    } catch { return null; }
  };

  app.get("/api/hla/fmcsa/:dot", requireHlaAuth, async (req, res) => {
    const data = await fmcsaLookup(req.params.dot);
    res.json({ data });
  });

  // Platform users (combined broker + carrier list)
  app.get("/api/hla/users", requireHlaAuth, async (_req, res) => {
    try {
      const p = hlaPool();
      const brokerQ = await p.query(`
        SELECT
          c.id, c.name AS company_name, c.name AS legal_name, c.dot AS dot_number, c.mc AS mc_number,
          (SELECT email FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS company_email,
          NULL AS company_phone, c.created_at,
          (SELECT email FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_email,
          (SELECT name FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_contact,
          NULL AS primary_phone
        FROM hv_companies c
        ORDER BY c.created_at DESC
      `);
      const carrierQ = await p.query(`
        SELECT c.id, c.name AS company_name, c.name AS legal_name,
               c.dot_number, c.mc_number, c.email AS company_email, c.phone AS company_phone,
               (SELECT name FROM ct_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_contact,
               (SELECT email FROM ct_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_email,
               c.phone AS primary_phone, c.created_at
        FROM ct_companies c ORDER BY c.created_at DESC
      `);

      // Plans + payment status
      const plansQ = await p.query("SELECT * FROM hla_user_plans");
      const plansMap = new Map<string, any>();
      plansQ.rows.forEach((pl: any) => plansMap.set(`${pl.user_type}:${pl.user_id}`, pl));

      // Last payment status
      const payQ = await p.query(`
        SELECT user_type, user_id,
          MAX(CASE WHEN status='paid' THEN transaction_date END) AS last_paid,
          MIN(CASE WHEN status='upcoming' AND transaction_date<=CURRENT_DATE THEN transaction_date END) AS earliest_due
        FROM hla_payments GROUP BY user_type, user_id
      `);
      const payMap = new Map<string, any>();
      payQ.rows.forEach((r: any) => payMap.set(`${r.user_type}:${r.user_id}`, r));

      const buildCard = (userType: string) => (u: any) => {
        const key = `${userType}:${u.id}`;
        const plan = plansMap.get(key) || null;
        const pay = payMap.get(key);
        let paymentStatus: 'current' | 'past_due' = 'current';
        let daysPastDue = 0;
        if (pay?.earliest_due) {
          const d = new Date(pay.earliest_due);
          const diff = Math.floor((Date.now() - d.getTime()) / 86400000);
          if (diff > 0) { paymentStatus = 'past_due'; daysPastDue = diff; }
        }
        return { ...u, user_type: userType, plan, payment_status: paymentStatus, days_past_due: daysPastDue };
      };

      const brokers = brokerQ.rows.map(buildCard('broker'));
      const carriers = carrierQ.rows.map(buildCard('carrier'));
      await p.end();
      res.json({ brokers, carriers });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Single user detail
  app.get("/api/hla/users/:type/:id", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const p = hlaPool();
      let user: any = null;
      if (type === 'broker') {
        const r = await p.query(`
          SELECT c.id, c.name AS company_name, c.name AS legal_name, c.dot AS dot_number, c.mc AS mc_number,
            (SELECT email FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS company_email,
            NULL AS company_phone, c.created_at,
            (SELECT email FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_email,
            (SELECT name FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_contact,
            NULL AS primary_phone, c.address
          FROM hv_companies c WHERE c.id=$1
        `, [id]);
        user = r.rows[0];
      } else {
        const r = await p.query(`
          SELECT c.id, c.name AS company_name, c.name AS legal_name,
            c.dot_number, c.mc_number, c.email AS company_email, c.phone AS company_phone,
            (SELECT name FROM ct_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_contact,
            (SELECT email FROM ct_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS primary_email,
            c.phone AS primary_phone, c.created_at, c.address
          FROM ct_companies c WHERE c.id=$1`, [id]);
        user = r.rows[0];
      }
      if (!user) { await p.end(); return res.status(404).json({ error: "Not found" }); }

      const planR = await p.query("SELECT * FROM hla_user_plans WHERE user_type=$1 AND user_id=$2", [type, id]);
      const payR = await p.query("SELECT * FROM hla_payments WHERE user_type=$1 AND user_id=$2 ORDER BY transaction_date DESC", [type, id]);
      const docR = await p.query("SELECT id, doc_type, file_name, mime_type, notes, uploaded_at FROM hla_documents WHERE user_type=$1 AND user_id=$2 ORDER BY uploaded_at DESC", [type, id]);
      const insR = await p.query("SELECT * FROM hla_insurances WHERE user_type=$1 AND user_id=$2 ORDER BY created_at DESC", [type, id]);
      const flagR = await p.query("SELECT * FROM hla_compliance_flags WHERE user_type=$1 AND user_id=$2 AND active=true", [type, id]);
      const ratR = await p.query("SELECT * FROM hla_ratings WHERE to_user_type=$1 AND to_user_id=$2 ORDER BY created_at DESC", [type, id]);

      // Calculate health
      const ratings = ratR.rows;
      let health = 100;
      if (ratings.length > 0) {
        const avg = (ratings.reduce((s: number, r: any) =>
          s + ((r.communication || 0) + (r.payment || 0) + (r.transparency || 0)) / 3, 0)) / ratings.length;
        health = Math.round(avg * 20); // 5-star scale → 100%
      }

      // FMCSA lookup
      const fmcsa = user.dot_number ? await fmcsaLookup(user.dot_number) : null;

      await p.end();
      res.json({
        user, plan: planR.rows[0] || null, payments: payR.rows, documents: docR.rows,
        insurances: insR.rows, compliance_flags: flagR.rows, ratings, health, fmcsa
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Plan upsert
  app.put("/api/hla/users/:type/:id/plan", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const f = req.body;
      const p = hlaPool();
      await p.query(`
        INSERT INTO hla_user_plans (user_type, user_id, profile_type, ucr_verified, interstate, intrastate,
          billing_plan, plan_type, core_fee, additional_users, seat_fee, billing_date, suspended, suspended_reason, notes, updated_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
        ON CONFLICT (user_type, user_id) DO UPDATE SET
          profile_type=$3, ucr_verified=$4, interstate=$5, intrastate=$6,
          billing_plan=$7, plan_type=$8, core_fee=$9, additional_users=$10, seat_fee=$11,
          billing_date=$12, suspended=$13, suspended_reason=$14, notes=$15, updated_at=NOW()
      `, [type, id, f.profile_type, !!f.ucr_verified, !!f.interstate, !!f.intrastate,
          f.billing_plan, f.plan_type || 'monthly', f.core_fee || 0, f.additional_users || 0,
          f.seat_fee || 0, f.billing_date || 1, !!f.suspended, f.suspended_reason || null, f.notes || null]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hla/users/:type/:id/suspend", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const { suspended, reason } = req.body;
      const p = hlaPool();
      await p.query(`
        INSERT INTO hla_user_plans (user_type, user_id, suspended, suspended_reason, updated_at)
        VALUES ($1,$2,$3,$4,NOW())
        ON CONFLICT (user_type, user_id) DO UPDATE SET suspended=$3, suspended_reason=$4, updated_at=NOW()
      `, [type, id, !!suspended, reason || null]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Payments
  app.post("/api/hla/users/:type/:id/payments", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const f = req.body;
      const p = hlaPool();
      const r = await p.query(`
        INSERT INTO hla_payments (user_type, user_id, amount, status, transaction_date, description, payment_type, method, reference)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
      `, [type, id, f.amount, f.status, f.transaction_date, f.description, f.payment_type || 'subscription', f.method, f.reference]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/hla/payments/:id", requireHlaAuth, async (req, res) => {
    try {
      const { status, amount, transaction_date, description } = req.body;
      const p = hlaPool();
      await p.query("UPDATE hla_payments SET status=COALESCE($1,status), amount=COALESCE($2,amount), transaction_date=COALESCE($3,transaction_date), description=COALESCE($4,description) WHERE id=$5",
        [status, amount, transaction_date, description, req.params.id]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/hla/payments/:id", requireHlaAuth, async (req, res) => {
    const p = hlaPool();
    await p.query("DELETE FROM hla_payments WHERE id=$1", [req.params.id]);
    await p.end();
    res.json({ ok: true });
  });

  // Documents
  app.post("/api/hla/users/:type/:id/documents", requireHlaAuth, async (req: any, res) => {
    try {
      const { type, id } = req.params;
      const { doc_type, file_name, file_data, mime_type, notes } = req.body;
      const p = hlaPool();
      const r = await p.query(`
        INSERT INTO hla_documents (user_type, user_id, doc_type, file_name, file_data, mime_type, notes, uploaded_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id, doc_type, file_name, mime_type, notes, uploaded_at
      `, [type, id, doc_type, file_name, file_data, mime_type, notes, req.session.hlaAdminId]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/hla/documents/:id/download", requireHlaAuth, async (req, res) => {
    const p = hlaPool();
    const r = await p.query("SELECT file_name, file_data, mime_type FROM hla_documents WHERE id=$1", [req.params.id]);
    await p.end();
    if (!r.rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(r.rows[0]);
  });

  app.delete("/api/hla/documents/:id", requireHlaAuth, async (req, res) => {
    const p = hlaPool();
    await p.query("DELETE FROM hla_documents WHERE id=$1", [req.params.id]);
    await p.end();
    res.json({ ok: true });
  });

  // Insurances
  app.post("/api/hla/users/:type/:id/insurances", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const f = req.body;
      const p = hlaPool();
      const r = await p.query(`
        INSERT INTO hla_insurances (user_type, user_id, policy_number, provider, coverage_amount, bond_amount, expiration_date, certificate_holder, status, notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *
      `, [type, id, f.policy_number, f.provider, f.coverage_amount, f.bond_amount, f.expiration_date, !!f.certificate_holder, f.status || 'active', f.notes]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.patch("/api/hla/insurances/:id", requireHlaAuth, async (req, res) => {
    try {
      const f = req.body;
      const p = hlaPool();
      await p.query(`UPDATE hla_insurances SET
        policy_number=COALESCE($1,policy_number), provider=COALESCE($2,provider),
        coverage_amount=COALESCE($3,coverage_amount), bond_amount=COALESCE($4,bond_amount),
        expiration_date=COALESCE($5,expiration_date), certificate_holder=COALESCE($6,certificate_holder),
        status=COALESCE($7,status), notes=COALESCE($8,notes) WHERE id=$9`,
        [f.policy_number, f.provider, f.coverage_amount, f.bond_amount, f.expiration_date,
         f.certificate_holder, f.status, f.notes, req.params.id]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/hla/insurances/:id", requireHlaAuth, async (req, res) => {
    const p = hlaPool();
    await p.query("DELETE FROM hla_insurances WHERE id=$1", [req.params.id]);
    await p.end();
    res.json({ ok: true });
  });

  // Compliance flags
  app.post("/api/hla/users/:type/:id/flags", requireHlaAuth, async (req: any, res) => {
    try {
      const { type, id } = req.params;
      const { flag_type, notes } = req.body;
      const p = hlaPool();
      const r = await p.query(`
        INSERT INTO hla_compliance_flags (user_type, user_id, flag_type, notes, created_by)
        VALUES ($1,$2,$3,$4,$5) RETURNING *
      `, [type, id, flag_type, notes, req.session.hlaAdminId]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.delete("/api/hla/flags/:id", requireHlaAuth, async (req, res) => {
    const p = hlaPool();
    await p.query("UPDATE hla_compliance_flags SET active=false WHERE id=$1", [req.params.id]);
    await p.end();
    res.json({ ok: true });
  });

  // Ratings
  app.post("/api/hla/ratings", requireHlaAuth, async (req, res) => {
    try {
      const f = req.body;
      const p = hlaPool();
      const r = await p.query(`
        INSERT INTO hla_ratings (from_user_type, from_user_id, to_user_type, to_user_id,
          order_id, communication, payment, transparency, notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *
      `, [f.from_user_type, f.from_user_id, f.to_user_type, f.to_user_id,
          f.order_id, f.communication, f.payment, f.transparency, f.notes]);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Create new platform account (broker → CRM, carrier → TMS) ─────────
  app.post("/api/hla/users", requireHlaAuth, async (req, res) => {
    try {
      const f = req.body || {};
      const type = f.user_type;
      if (type !== 'broker' && type !== 'carrier') return res.status(400).json({ error: "user_type required" });
      if (!f.company_name || !f.admin_email || !f.admin_password) {
        return res.status(400).json({ error: "company_name, admin_email and admin_password are required" });
      }
      const bcrypt = await import('bcryptjs');
      const hash = await bcrypt.default.hash(f.admin_password, 10);
      const p = hlaPool();

      if (type === 'broker') {
        const dup = await p.query("SELECT id FROM hv_users WHERE email=$1", [f.admin_email.toLowerCase()]);
        if (dup.rows.length) { await p.end(); return res.status(400).json({ error: "Email already registered" }); }
        const c = await p.query(
          "INSERT INTO hv_companies (name, dot, mc, address) VALUES ($1,$2,$3,$4) RETURNING id",
          [f.company_name, f.dot_number || null, f.mc_number || null, f.address || null]
        );
        const cid = c.rows[0].id;
        await p.query(
          "INSERT INTO hv_users (company_id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,'super_admin')",
          [cid, f.admin_email.toLowerCase(), hash, f.admin_name || f.admin_email]
        );
        await p.end();
        res.json({ id: cid, user_type: 'broker' });
      } else {
        const dup = await p.query("SELECT id FROM ct_companies WHERE email=$1", [f.admin_email.toLowerCase()]);
        if (dup.rows.length) { await p.end(); return res.status(400).json({ error: "Email already registered" }); }
        const c = await p.query(
          "INSERT INTO ct_companies (name, mc_number, dot_number, email, phone, address) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
          [f.company_name, f.mc_number || null, f.dot_number || null, f.admin_email.toLowerCase(), f.phone || null, f.address || null]
        );
        const cid = c.rows[0].id;
        await p.query(
          "INSERT INTO ct_users (company_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,'admin')",
          [cid, f.admin_name || f.admin_email, f.admin_email.toLowerCase(), hash]
        );
        await p.end();
        res.json({ id: cid, user_type: 'carrier' });
      }
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════ Broker Onboarding (Begin Onboarding link) ════════════════
  // Create or fetch the public onboarding link for a broker
  app.post("/api/hla/users/broker/:id/onboarding-link", requireHlaAuth, async (req, res) => {
    try {
      const brokerId = parseInt(req.params.id, 10);
      if (!Number.isFinite(brokerId)) return res.status(400).json({ error: "Invalid broker id" });
      const p = hlaPool();
      const existing = await p.query(
        "SELECT token, status, plaid_verified, fmcsa_verified FROM hla_broker_onboarding WHERE broker_id=$1 ORDER BY id DESC LIMIT 1",
        [brokerId]
      );
      let token: string;
      let status: string;
      let plaid_verified: boolean;
      let fmcsa_verified: boolean;
      if (existing.rows.length) {
        token = existing.rows[0].token;
        status = existing.rows[0].status;
        plaid_verified = existing.rows[0].plaid_verified;
        fmcsa_verified = existing.rows[0].fmcsa_verified;
      } else {
        token = (await import("crypto")).randomBytes(24).toString("hex");
        await p.query(
          "INSERT INTO hla_broker_onboarding (broker_id, token, status) VALUES ($1,$2,'pending')",
          [brokerId, token]
        );
        status = "pending";
        plaid_verified = false;
        fmcsa_verified = false;
      }
      await p.end();
      const proto = (req.headers["x-forwarded-proto"] as string) || req.protocol || "https";
      const host = req.headers["x-forwarded-host"] || req.get("host");
      const url = `${proto}://${host}/onboarding/broker/${token}`;
      res.json({ token, url, status, plaid_verified, fmcsa_verified });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Get current onboarding status for HLA card display
  app.get("/api/hla/users/broker/:id/onboarding-status", requireHlaAuth, async (req, res) => {
    try {
      const brokerId = parseInt(req.params.id, 10);
      const p = hlaPool();
      const r = await p.query(
        "SELECT token, status, plaid_verified, fmcsa_verified, submitted_at, created_at FROM hla_broker_onboarding WHERE broker_id=$1 ORDER BY id DESC LIMIT 1",
        [brokerId]
      );
      await p.end();
      res.json(r.rows[0] || null);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Public onboarding endpoints (no auth, token-gated) ──
  app.get("/api/onboarding/broker/:token", async (req, res) => {
    try {
      const p = hlaPool();
      const r = await p.query(
        `SELECT o.*, c.name AS broker_company_name
           FROM hla_broker_onboarding o
           LEFT JOIN hv_companies c ON c.id = o.broker_id
          WHERE o.token=$1 LIMIT 1`,
        [req.params.token]
      );
      await p.end();
      if (!r.rows[0]) return res.status(404).json({ error: "Invalid or expired link" });
      const o = r.rows[0];
      res.json({
        broker_company_name: o.broker_company_name,
        company_name: o.company_name,
        company_address: o.company_address,
        company_phone: o.company_phone,
        company_email: o.company_email,
        contact_name: o.contact_name,
        contact_email: o.contact_email,
        contact_phone: o.contact_phone,
        dot_number: o.dot_number,
        mc_number: o.mc_number,
        has_logo: !!o.logo_data,
        fmcsa_verified: o.fmcsa_verified,
        fmcsa_snapshot: o.fmcsa_snapshot,
        plaid_verified: o.plaid_verified,
        status: o.status,
      });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.put("/api/onboarding/broker/:token", async (req, res) => {
    try {
      const f = req.body || {};
      // Reject oversize logo uploads (>2MB raw, ~2.7MB base64)
      if (f.logo_data && typeof f.logo_data === "string" && f.logo_data.length > 3_000_000) {
        return res.status(413).json({ error: "Logo file too large. Max 2MB." });
      }
      const p = hlaPool();
      const exists = await p.query("SELECT id, status FROM hla_broker_onboarding WHERE token=$1", [req.params.token]);
      if (!exists.rows[0]) { await p.end(); return res.status(404).json({ error: "Invalid link" }); }
      if (exists.rows[0].status === "complete") { await p.end(); return res.status(400).json({ error: "Onboarding already complete" }); }
      await p.query(
        `UPDATE hla_broker_onboarding SET
            company_name=COALESCE($1,company_name),
            company_address=COALESCE($2,company_address),
            company_phone=COALESCE($3,company_phone),
            company_email=COALESCE($4,company_email),
            contact_name=COALESCE($5,contact_name),
            contact_email=COALESCE($6,contact_email),
            contact_phone=COALESCE($7,contact_phone),
            dot_number=COALESCE($8,dot_number),
            mc_number=COALESCE($9,mc_number),
            logo_data=COALESCE($10,logo_data),
            logo_mime=COALESCE($11,logo_mime),
            status=CASE WHEN status='pending' THEN 'in_progress' ELSE status END
          WHERE token=$12`,
        [
          f.company_name ?? null, f.company_address ?? null, f.company_phone ?? null, f.company_email ?? null,
          f.contact_name ?? null, f.contact_email ?? null, f.contact_phone ?? null,
          f.dot_number ?? null, f.mc_number ?? null,
          f.logo_data ?? null, f.logo_mime ?? null,
          req.params.token,
        ]
      );
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // FMCSA live confirmation by DOT — must have active broker authority
  app.post("/api/onboarding/broker/:token/fmcsa-verify", async (req, res) => {
    try {
      const { dot } = req.body || {};
      if (!dot) return res.status(400).json({ error: "DOT required" });
      const r = await fetch(`https://mobile.fmcsa.dot.gov/qc/services/carriers/${dot}?webKey=${FMCSA_KEY}`);
      if (!r.ok) return res.status(400).json({ error: "FMCSA lookup failed" });
      const data: any = await r.json();
      const carrier = data?.content?.carrier;
      if (!carrier) return res.status(404).json({ error: "DOT not found in FMCSA" });
      // Require active broker authority + allowed to operate
      const brokerStatus = carrier.brokerAuthorityStatus;
      const allowed = carrier.allowedToOperate;
      const hasBrokerAuth = brokerStatus === "A" || brokerStatus === "Active";
      if (!hasBrokerAuth || allowed !== "Y") {
        return res.status(400).json({
          error: "This DOT does not have active broker authority on FMCSA. Verify your DOT/MC and try again.",
          brokerAuthorityStatus: brokerStatus,
          allowedToOperate: allowed,
        });
      }
      const snapshot = {
        legalName: carrier.legalName, dbaName: carrier.dbaName,
        dotNumber: carrier.dotNumber, allowedToOperate: carrier.allowedToOperate,
        brokerAuthorityStatus: brokerStatus,
        statusCode: carrier.statusCode, phyStreet: carrier.phyStreet,
        phyCity: carrier.phyCity, phyState: carrier.phyState, phyZipcode: carrier.phyZipcode,
        telephone: carrier.telephone, totalDrivers: carrier.totalDrivers, totalPowerUnits: carrier.totalPowerUnits,
      };
      const p = hlaPool();
      await p.query(
        "UPDATE hla_broker_onboarding SET dot_number=$1, fmcsa_verified=true, fmcsa_snapshot=$2 WHERE token=$3",
        [String(dot), snapshot, req.params.token]
      );
      await p.end();
      res.json({ ok: true, snapshot });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Plaid IDV — create session (returns shareable URL)
  app.post("/api/onboarding/broker/:token/plaid-create", async (req, res) => {
    try {
      if (!process.env.PLAID_IDV_TEMPLATE_ID) return res.status(500).json({ error: "Plaid IDV template not configured" });
      const p = hlaPool();
      const r = await p.query(
        "SELECT id, contact_name, contact_email, contact_phone FROM hla_broker_onboarding WHERE token=$1",
        [req.params.token]
      );
      if (!r.rows[0]) { await p.end(); return res.status(404).json({ error: "Invalid link" }); }
      const row = r.rows[0];
      const nameParts = (row.contact_name || "").trim().split(/\s+/);
      const givenName = nameParts[0] || "";
      const familyName = nameParts.slice(1).join(" ") || nameParts[0] || "";
      const rawPhone = (row.contact_phone || "").replace(/\D/g, "");
      const e164 = rawPhone.startsWith("1") && rawPhone.length === 11 ? `+${rawPhone}`
        : rawPhone.length === 10 ? `+1${rawPhone}`
        : (rawPhone.length > 0 && row.contact_phone?.startsWith("+")) ? row.contact_phone : null;

      const idv = await (plaidClient as any).identityVerificationCreate({
        template_id: process.env.PLAID_IDV_TEMPLATE_ID,
        gave_consent: true,
        is_shareable: true,
        user: {
          client_user_id: `hv-broker-onb-${row.id}`,
          ...(row.contact_email ? { email_address: row.contact_email } : {}),
          ...(e164 ? { phone_number: e164 } : {}),
          ...(givenName ? { name: { given_name: givenName, family_name: familyName } } : {}),
        },
      });
      const sessionId: string = idv.data.id;
      const shareableUrl: string = idv.data.shareable_url;
      await p.query("UPDATE hla_broker_onboarding SET plaid_session_id=$1 WHERE id=$2", [sessionId, row.id]);
      await p.end();
      res.json({ session_id: sessionId, session_url: shareableUrl });
    } catch (e: any) {
      const errBody = e?.response?.data;
      const msg = errBody ? `Plaid error: ${errBody.error_code || ""} ${errBody.error_message || ""}`.trim() : (e?.message || "Plaid error");
      console.error("[HLA onboarding IDV create]", msg, errBody || e);
      res.status(500).json({ error: msg });
    }
  });

  // Plaid IDV — check status
  app.post("/api/onboarding/broker/:token/plaid-check", async (req, res) => {
    try {
      const p = hlaPool();
      const r = await p.query(
        "SELECT id, contact_name, plaid_session_id FROM hla_broker_onboarding WHERE token=$1",
        [req.params.token]
      );
      if (!r.rows[0]) { await p.end(); return res.status(404).json({ error: "Invalid link" }); }
      const sessionId = r.rows[0].plaid_session_id;
      if (!sessionId) { await p.end(); return res.status(400).json({ error: "No verification session. Start verification first." }); }
      const applicationName: string = (r.rows[0].contact_name || "").trim().toLowerCase();
      const idv = await (plaidClient as any).identityVerificationGet({ identity_verification_id: sessionId });
      const status: string = idv.data.status;
      if (status !== "success") {
        await p.end();
        return res.status(400).json({
          error: status === "failed" ? "Verification was unsuccessful. Please try again." : "Verification still in progress. Complete the Plaid steps and try again.",
          status,
        });
      }
      // Confirm the verified ID matches the primary contact name
      let idName: string | null = null;
      const docData = idv.data.documentary_verification;
      const extracted = docData?.documents?.[0]?.extracted_data;
      if (extracted) {
        idName = [extracted.first_name, extracted.last_name].filter(Boolean).join(" ") || null;
      }
      if (!idName && idv.data.user?.name) {
        const n = idv.data.user.name;
        idName = [n.given_name, n.family_name].filter(Boolean).join(" ") || null;
      }
      const nameMatched = (idName && applicationName)
        ? idName.trim().toLowerCase() === applicationName
        : false;
      if (!nameMatched) {
        await p.end();
        return res.status(400).json({
          error: `The name on the verified ID${idName ? ` ("${idName}")` : ""} does not match the primary contact name${applicationName ? ` ("${r.rows[0].contact_name}")` : ""}. Please re-verify with the matching person.`,
          idName, applicationName: r.rows[0].contact_name,
        });
      }
      await p.query("UPDATE hla_broker_onboarding SET plaid_verified=true WHERE id=$1", [r.rows[0].id]);
      await p.end();
      res.json({ ok: true, status, idName, nameMatched: true });
    } catch (e: any) { res.status(500).json({ error: e?.message || "Plaid check error" }); }
  });

  // Final submit — pushes data into hv_companies and marks complete
  app.post("/api/onboarding/broker/:token/complete", async (req, res) => {
    try {
      const p = hlaPool();
      const r = await p.query("SELECT * FROM hla_broker_onboarding WHERE token=$1", [req.params.token]);
      if (!r.rows[0]) { await p.end(); return res.status(404).json({ error: "Invalid link" }); }
      const o = r.rows[0];
      if (!o.plaid_verified) { await p.end(); return res.status(400).json({ error: "Plaid identity verification must be completed before submitting." }); }
      if (!o.company_name || !o.contact_name || !o.contact_email || !o.dot_number || !o.mc_number) {
        await p.end();
        return res.status(400).json({ error: "Please complete all required fields before submitting." });
      }
      await p.query(
        "UPDATE hv_companies SET name=$1, dot=$2, mc=$3, address=$4 WHERE id=$5",
        [o.company_name, o.dot_number, o.mc_number, o.company_address, o.broker_id]
      );
      await p.query(
        "UPDATE hla_broker_onboarding SET status='complete', submitted_at=NOW() WHERE id=$1",
        [o.id]
      );
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Public logo serve
  app.get("/api/onboarding/broker/:token/logo", async (req, res) => {
    try {
      const p = hlaPool();
      const r = await p.query("SELECT logo_data, logo_mime FROM hla_broker_onboarding WHERE token=$1", [req.params.token]);
      await p.end();
      if (!r.rows[0]?.logo_data) return res.status(404).end();
      const buf = Buffer.from(r.rows[0].logo_data, "base64");
      res.setHeader("Content-Type", r.rows[0].logo_mime || "image/png");
      res.send(buf);
    } catch { res.status(500).end(); }
  });

  // ── Edit company info (DOT, MC, name, email, phone, address) ─────────
  app.patch("/api/hla/users/:type/:id", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const f = req.body || {};
      const p = hlaPool();
      if (type === 'broker') {
        await p.query(
          "UPDATE hv_companies SET name=COALESCE($1,name), dot=COALESCE($2,dot), mc=COALESCE($3,mc), address=COALESCE($4,address) WHERE id=$5",
          [f.company_name ?? null, f.dot_number ?? null, f.mc_number ?? null, f.address ?? null, id]
        );
      } else {
        await p.query(
          `UPDATE ct_companies SET name=COALESCE($1,name), dot_number=COALESCE($2,dot_number), mc_number=COALESCE($3,mc_number),
              email=COALESCE($4,email), phone=COALESCE($5,phone), address=COALESCE($6,address) WHERE id=$7`,
          [f.company_name ?? null, f.dot_number ?? null, f.mc_number ?? null,
           f.email ? String(f.email).toLowerCase() : null, f.phone ?? null, f.address ?? null, id]
        );
      }
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── List all users (sub-accounts) for a platform account ─────────
  app.get("/api/hla/users/:type/:id/sub-users", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const p = hlaPool();
      let rows: any[] = [];
      if (type === 'broker') {
        const r = await p.query("SELECT id, email, name, role, active, created_at FROM hv_users WHERE company_id=$1 ORDER BY created_at ASC", [id]);
        rows = r.rows;
      } else {
        const r = await p.query("SELECT id, email, name, role, created_at, true AS active FROM ct_users WHERE company_id=$1 ORDER BY created_at ASC", [id]);
        rows = r.rows;
      }
      await p.end();
      res.json(rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Grant a new user platform access to this account ─────────
  app.post("/api/hla/users/:type/:id/sub-users", requireHlaAuth, async (req, res) => {
    try {
      const { type, id } = req.params;
      const f = req.body || {};
      if (!f.email || !f.password) return res.status(400).json({ error: "email and password required" });
      const bcrypt = await import('bcryptjs');
      const hash = await bcrypt.default.hash(f.password, 10);
      const p = hlaPool();
      if (type === 'broker') {
        const dup = await p.query("SELECT id FROM hv_users WHERE email=$1", [f.email.toLowerCase()]);
        if (dup.rows.length) { await p.end(); return res.status(400).json({ error: "Email already in use" }); }
        const r = await p.query(
          "INSERT INTO hv_users (company_id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,$5) RETURNING id, email, name, role, active, created_at",
          [id, f.email.toLowerCase(), hash, f.name || f.email, f.role || 'user']
        );
        await p.end();
        res.json(r.rows[0]);
      } else {
        const dup = await p.query("SELECT id FROM ct_users WHERE email=$1", [f.email.toLowerCase()]);
        if (dup.rows.length) { await p.end(); return res.status(400).json({ error: "Email already in use" }); }
        const r = await p.query(
          "INSERT INTO ct_users (company_id, email, password_hash, name, role) VALUES ($1,$2,$3,$4,$5) RETURNING id, email, name, role, created_at",
          [id, f.email.toLowerCase(), hash, f.name || f.email, f.role || 'admin']
        );
        await p.end();
        res.json({ ...r.rows[0], active: true });
      }
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Update sub-user (name, role, active, password reset) ─────────
  app.patch("/api/hla/sub-users/:type/:userId", requireHlaAuth, async (req, res) => {
    try {
      const { type, userId } = req.params;
      const f = req.body || {};
      const p = hlaPool();
      let newHash: string | null = null;
      if (f.password) {
        const bcrypt = await import('bcryptjs');
        newHash = await bcrypt.default.hash(f.password, 10);
      }
      if (type === 'broker') {
        await p.query(
          "UPDATE hv_users SET name=COALESCE($1,name), role=COALESCE($2,role), active=COALESCE($3,active), password_hash=COALESCE($4,password_hash) WHERE id=$5",
          [f.name ?? null, f.role ?? null, typeof f.active === 'boolean' ? f.active : null, newHash, userId]
        );
      } else {
        await p.query(
          "UPDATE ct_users SET name=COALESCE($1,name), role=COALESCE($2,role), password_hash=COALESCE($3,password_hash) WHERE id=$4",
          [f.name ?? null, f.role ?? null, newHash, userId]
        );
      }
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // ── Revoke / delete sub-user access ─────────
  app.delete("/api/hla/sub-users/:type/:userId", requireHlaAuth, async (req, res) => {
    try {
      const { type, userId } = req.params;
      const p = hlaPool();
      if (type === 'broker') await p.query("DELETE FROM hv_users WHERE id=$1", [userId]);
      else await p.query("DELETE FROM ct_users WHERE id=$1", [userId]);
      await p.end();
      res.json({ ok: true });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Market IQ
  app.get("/api/hla/market-iq", requireHlaAuth, async (req, res) => {
    try {
      const p = hlaPool();
      // Pull from hla_market_iq plus auto-derive from existing hv_orders
      const manual = await p.query("SELECT * FROM hla_market_iq ORDER BY posted_date DESC NULLS LAST, created_at DESC LIMIT 500");

      // Derive from hv_orders (broker posted loads & dispatched)
      let derived: any[] = [];
      try {
        const r = await p.query(`
          SELECT o.id, o.vehicle, o.pickup_city, o.pickup_state, o.dropoff_city, o.dropoff_state,
            o.created_at AS posted_date, o.delivered_at AS moved_date, o.price AS rate,
            CASE WHEN o.delivered_at IS NOT NULL OR o.carrier_id IS NOT NULL THEN 'moved' ELSE 'posted' END AS status,
            o.company_id AS broker_id, o.carrier_id,
            (SELECT name FROM hv_companies WHERE id=o.company_id) AS broker_name,
            (SELECT name FROM hv_carriers WHERE id=o.carrier_id) AS carrier_name
          FROM hv_orders o ORDER BY o.created_at DESC LIMIT 500
        `);
        derived = r.rows.map((o: any) => ({
          id: `hv_${o.id}`, source_system: 'haul_vin',
          vehicle_year: null, vehicle_make: o.vehicle, vehicle_model: '', vehicle_type: '',
          operable: true,
          pickup_city: o.pickup_city, pickup_state: o.pickup_state,
          dropoff_city: o.dropoff_city, dropoff_state: o.dropoff_state,
          posted_date: o.posted_date, moved_date: o.moved_date, rate: o.rate,
          status: o.status, broker_id: o.broker_id, broker_name: o.broker_name,
          carrier_id: o.carrier_id, carrier_name: o.carrier_name
        }));
      } catch {}
      await p.end();
      res.json({ manual: manual.rows, derived });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.post("/api/hla/market-iq", requireHlaAuth, async (req, res) => {
    try {
      const f = req.body;
      const p = hlaPool();
      const r = await p.query(`
        INSERT INTO hla_market_iq (vehicle_year, vehicle_make, vehicle_model, vehicle_type, operable,
          pickup_city, pickup_state, dropoff_city, dropoff_state, posted_date, moved_date, rate, status,
          broker_id, broker_name, carrier_id, carrier_name, source_system)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING *
      `, [f.vehicle_year, f.vehicle_make, f.vehicle_model, f.vehicle_type, !!f.operable,
          f.pickup_city, f.pickup_state, f.dropoff_city, f.dropoff_state,
          f.posted_date, f.moved_date, f.rate, f.status || 'posted',
          f.broker_id, f.broker_name, f.carrier_id, f.carrier_name, f.source_system || 'manual']);
      await p.end();
      res.json(r.rows[0]);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  // Reports
  app.get("/api/hla/reports/revenue", requireHlaAuth, async (_req, res) => {
    try {
      const p = hlaPool();
      const totalsR = await p.query(`
        SELECT user_type,
          COALESCE(SUM(CASE WHEN status='paid' AND transaction_date >= date_trunc('month', CURRENT_DATE) THEN amount ELSE 0 END), 0) AS month_paid,
          COALESCE(SUM(CASE WHEN status='paid' THEN amount ELSE 0 END), 0) AS lifetime_paid
        FROM hla_payments GROUP BY user_type
      `);
      const byUserR = await p.query(`
        SELECT user_type, user_id, SUM(amount) AS total
        FROM hla_payments WHERE status='paid' AND transaction_date >= date_trunc('month', CURRENT_DATE)
        GROUP BY user_type, user_id ORDER BY total DESC LIMIT 50
      `);
      await p.end();
      res.json({ totals: totalsR.rows, by_user: byUserR.rows });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/hla/reports/failed-payments", requireHlaAuth, async (_req, res) => {
    try {
      const p = hlaPool();
      const r = await p.query(`
        SELECT user_type, user_id, COUNT(*) AS failed_count, SUM(amount) AS failed_total,
               MAX(transaction_date) AS last_failed
        FROM hla_payments WHERE status='failed'
        GROUP BY user_type, user_id ORDER BY failed_total DESC
      `);
      await p.end();
      res.json(r.rows);
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/hla/reports/account-list", requireHlaAuth, async (_req, res) => {
    try {
      const p = hlaPool();
      const brokers = (await p.query(`
        SELECT c.id, c.name AS company_name, c.dot AS dot_number, c.mc AS mc_number,
          (SELECT email FROM hv_users u WHERE u.company_id=c.id ORDER BY created_at ASC LIMIT 1) AS email,
          c.created_at FROM hv_companies c ORDER BY c.created_at DESC
      `)).rows;
      const carriers = (await p.query(`
        SELECT id, name AS company_name, dot_number, mc_number, email, created_at
        FROM ct_companies ORDER BY created_at DESC
      `)).rows;
      await p.end();
      res.json({ brokers, carriers });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/hla/reports/broker-fulfillment", requireHlaAuth, async (_req, res) => {
    try {
      const p = hlaPool();
      const r = await p.query(`
        SELECT
          COUNT(*) AS total_posted,
          COUNT(*) FILTER (WHERE carrier_id IS NOT NULL) AS dispatched,
          COUNT(*) FILTER (WHERE delivered_at IS NOT NULL) AS delivered
        FROM hv_orders
      `);
      const byBroker = await p.query(`
        SELECT o.company_id AS broker_id,
          (SELECT name FROM hv_companies WHERE id=o.company_id) AS broker_name,
          COUNT(*) AS posted,
          COUNT(*) FILTER (WHERE o.carrier_id IS NOT NULL) AS dispatched,
          COUNT(*) FILTER (WHERE o.delivered_at IS NOT NULL) AS delivered
        FROM hv_orders o
        GROUP BY o.company_id ORDER BY posted DESC
      `);
      await p.end();
      res.json({ totals: r.rows[0], by_broker: byBroker.rows });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  app.get("/api/hla/reports/vehicles-moved", requireHlaAuth, async (_req, res) => {
    try {
      const p = hlaPool();
      let total = 0; const breakdown: any = {};
      try {
        const r = await p.query("SELECT COUNT(*) AS c FROM hv_orders WHERE delivered_at IS NOT NULL");
        breakdown.broker_delivered = parseInt(r.rows[0].c); total += breakdown.broker_delivered;
      } catch { breakdown.broker_delivered = 0; }
      try {
        const r = await p.query("SELECT COUNT(*) AS c FROM ct_haul_loads WHERE delivered_at IS NOT NULL");
        breakdown.carrier_delivered = parseInt(r.rows[0].c); total += breakdown.carrier_delivered;
      } catch { breakdown.carrier_delivered = 0; }
      const monthlyR = await p.query(`
        SELECT date_trunc('month', delivered_at) AS month, COUNT(*) AS c
        FROM hv_orders WHERE delivered_at IS NOT NULL
        GROUP BY 1 ORDER BY 1 DESC LIMIT 12
      `).catch(() => ({ rows: [] }));
      await p.end();
      res.json({ total, breakdown, monthly: monthlyR.rows });
    } catch (err: any) { res.status(500).json({ error: err.message }); }
  });

  return httpServer;
}
