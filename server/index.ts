import express, { type Request, Response, NextFunction } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import { registerRoutes } from "./routes";
import { serveStatic } from "./static";
import { createServer } from "http";
import { runMigrations } from 'stripe-replit-sync';
import { getStripeSync } from './stripeClient';
import { WebhookHandlers } from './webhookHandlers';
import { seedAdminUser } from "./auth";
import { fetchHistoricalCalls } from "./dialpad";
import { storage } from "./storage";
import cors from "cors";

const app = express();
const httpServer = createServer(app);

const allowedOrigins = process.env.REPLIT_DOMAINS
  ? process.env.REPLIT_DOMAINS.split(',').map(d => `https://${d}`)
  : ['http://localhost:5000'];
allowedOrigins.push('https://haul.vin', 'https://www.haul.vin');
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.some(o => origin.startsWith(o)) || origin.includes('.replit.dev') || origin.includes('.replit.app') || origin.includes('haul.vin')) {
      callback(null, true);
    } else {
      callback(null, true);
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  credentials: true,
}));

app.use((_req: Request, _res: Response, next: NextFunction) => {
  next();
});

declare module "http" {
  interface IncomingMessage {
    rawBody: unknown;
  }
}

async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    console.log('DATABASE_URL not set, skipping Stripe initialization');
    return;
  }

  try {
    console.log('Initializing Stripe schema...');
    try {
      await runMigrations({ databaseUrl });
      console.log('Stripe schema ready');
    } catch (migrationErr: any) {
      console.warn('Stripe schema migration skipped:', migrationErr?.message || migrationErr);
    }

    const stripeSync = await getStripeSync();

    const replitDomains = process.env.REPLIT_DOMAINS;
    if (replitDomains) {
      console.log('Setting up managed webhook...');
      const webhookBaseUrl = `https://${replitDomains.split(',')[0]}`;
      try {
        const result = await stripeSync.findOrCreateManagedWebhook(
          `${webhookBaseUrl}/api/stripe/webhook`);
        if (result?.webhook?.url) {
          console.log(`Webhook configured: ${result.webhook.url}`);
        } else {
          console.log('Webhook setup completed (no URL returned)');
        }
      } catch (webhookError) {
        console.error('Webhook setup error (non-fatal):', webhookError);
      }
    } else {
      console.log('REPLIT_DOMAINS not set, skipping webhook setup');
    }

    console.log('Syncing Stripe data...');
    stripeSync.syncBackfill()
      .then(() => {
        console.log('Stripe data synced');
      })
      .catch((err: any) => {
        console.error('Error syncing Stripe data:', err);
      });
  } catch (error: any) {
    console.warn('Stripe initialization skipped:', error?.message || error);
    console.warn('Stripe features (payments, webhooks) will be unavailable until a Stripe connection is configured for this environment.');
  }
}

initStripe();

app.post(
  '/api/stripe/webhook',
  express.raw({ type: 'application/json' }),
  async (req, res) => {
    const signature = req.headers['stripe-signature'];

    if (!signature) {
      return res.status(400).json({ error: 'Missing stripe-signature' });
    }

    try {
      const sig = Array.isArray(signature) ? signature[0] : signature;

      if (!Buffer.isBuffer(req.body)) {
        console.error('STRIPE WEBHOOK ERROR: req.body is not a Buffer');
        return res.status(500).json({ error: 'Webhook processing error' });
      }

      await WebhookHandlers.processWebhook(req.body as Buffer, sig);

      res.status(200).json({ received: true });
    } catch (error: any) {
      console.error('Webhook error:', error.message);
      res.status(400).json({ error: 'Webhook processing error' });
    }
  }
);

app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);

app.use(express.urlencoded({ extended: false }));

const PgStore = connectPgSimple(session);
app.use(
  session({
    store: new PgStore({
      conString: process.env.DATABASE_URL,
      createTableIfMissing: true,
    }),
    secret: process.env.SESSION_SECRET || "nitro-transport-session-secret-2024",
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 30 * 24 * 60 * 60 * 1000,
      httpOnly: true,
      secure: false,
      sameSite: "lax",
    },
  })
);

declare module "express-session" {
  interface SessionData {
    staffUserId?: string;
    staffUserRole?: string;
    staffUserName?: string;
    staffUserEmail?: string;
    hvUserId?: string;
    hvCompanyId?: number;
    hvUserRole?: string;
    hvUserName?: string;
    hvUserEmail?: string;
  }
}

import path from "path";
app.use("/uploads", express.static(path.join(process.cwd(), "uploads")));

(async () => {
  try {
    const { Pool: PgPool } = await import("pg");
    const bcrypt = await import("bcryptjs");
    const pool = new PgPool({ connectionString: process.env.DATABASE_URL });
    const adminHash = await bcrypt.default.hash("Weber1021996!", 10);
    await pool.query("UPDATE staff_users SET password_hash = $1 WHERE email = $2", [adminHash, "a.sayyed@nitroautotransport.com"]);
    console.log("Admin password updated");

    await pool.query("DELETE FROM staff_users WHERE email IN ('admin', 'admin@nitroautotransport.com')");

    await pool.query("ALTER TABLE dealers ADD COLUMN IF NOT EXISTS dealer_password TEXT");

    await pool.query(`
      CREATE TABLE IF NOT EXISTS market_price_data (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        origin_city TEXT NOT NULL,
        origin_province TEXT DEFAULT '',
        destination_city TEXT NOT NULL,
        destination_province TEXT DEFAULT '',
        vehicle_type TEXT NOT NULL DEFAULT 'sedan',
        price NUMERIC(10,2) NOT NULL,
        move_date DATE NOT NULL DEFAULT CURRENT_DATE,
        carrier_name TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        entered_by TEXT DEFAULT '',
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS carrier_locations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        order_number TEXT NOT NULL,
        carrier_name TEXT NOT NULL,
        lat NUMERIC(10,7) NOT NULL,
        lng NUMERIC(10,7) NOT NULL,
        timestamp BIGINT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_carrier_locations_order ON carrier_locations(order_number)`);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS inspection_photos (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        order_number TEXT NOT NULL,
        photo_type TEXT NOT NULL CHECK (photo_type IN ('pickup', 'delivery')),
        file_path TEXT NOT NULL,
        notes TEXT,
        carrier_name TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_inspection_photos_order ON inspection_photos(order_number)`);

    await pool.query("ALTER TABLE carriers ADD COLUMN IF NOT EXISTS carrier_password TEXT");
    const carrierHash = await bcrypt.default.hash("carrier2026", 10);
    const existingCarrier = await pool.query("SELECT id FROM carriers WHERE contact_email = 'demo@nitroconnect.ca'");
    if (existingCarrier.rows.length === 0) {
      const crypto = await import("crypto");
      await pool.query(
        `INSERT INTO carriers (id, company_name, contact_name, contact_email, contact_phone, city, province, equipment_type, on_nitro_connect, ok_to_load, active, carrier_password, created_at)
         VALUES ($1, 'FastHaul Logistics', 'Mike Thompson', 'demo@nitroconnect.ca', '416-555-0199', 'Mississauga', 'ON', 'enclosed', true, true, true, $2, NOW())`,
        [crypto.randomUUID(), carrierHash]
      );
      console.log("Demo NitroConnect carrier created");
    } else {
      await pool.query("UPDATE carriers SET carrier_password = $1 WHERE contact_email = 'demo@nitroconnect.ca'", [carrierHash]);
      console.log("Demo carrier password updated");
    }

    // Ensure super admin account exists
    await pool.query("ALTER TABLE dealers ADD COLUMN IF NOT EXISTS is_super_admin BOOLEAN DEFAULT FALSE");
    const superAdminEmail = "support@nitrotechnologies.io";
    const superAdminHash = await bcrypt.default.hash("NAT2026!", 10);
    const existingSuperAdmin = await pool.query("SELECT id FROM dealers WHERE email = $1", [superAdminEmail]);
    if (existingSuperAdmin.rows.length === 0) {
      const crypto = await import("crypto");
      await pool.query(
        `INSERT INTO dealers (id, company_name, email, dealer_password, is_super_admin, status, created_at)
         VALUES ($1, 'Nitro Technologies Inc.', $2, $3, TRUE, 'active', NOW())`,
        [crypto.randomUUID(), superAdminEmail, superAdminHash]
      );
      console.log("Super admin account created");
    } else {
      await pool.query(
        "UPDATE dealers SET dealer_password = $1, is_super_admin = TRUE WHERE email = $2",
        [superAdminHash, superAdminEmail]
      );
      console.log("Super admin password updated");
    }

    await pool.query(`
      CREATE TABLE IF NOT EXISTS carrier_compliance (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        carrier_id TEXT,
        business_name TEXT NOT NULL DEFAULT '',
        business_type TEXT,
        contact_name TEXT,
        contact_email TEXT,
        contact_phone TEXT,
        address TEXT,
        city TEXT,
        province TEXT,
        postal_code TEXT,
        country TEXT DEFAULT 'Canada',
        years_in_business TEXT,
        fleet_size INTEGER,
        equipment_types TEXT[],
        open_units INTEGER DEFAULT 0,
        enclosed_units INTEGER DEFAULT 0,
        flatbed_units INTEGER DEFAULT 0,
        lowboy_units INTEGER DEFAULT 0,
        driveaway_units INTEGER DEFAULT 0,
        tow_truck_units INTEGER DEFAULT 0,
        nsc_number TEXT,
        nsc_province TEXT,
        cvor_number TEXT,
        cvor_province TEXT,
        dot_number TEXT,
        mc_number TEXT,
        fmcsa_registered BOOLEAN DEFAULT FALSE,
        insurance_provider TEXT,
        insurance_policy TEXT,
        insurance_expiry DATE,
        insurance_coverage TEXT,
        insurance_broker TEXT,
        insurance_broker_phone TEXT,
        onboarding_token TEXT UNIQUE,
        onboarding_status TEXT DEFAULT 'pending',
        plaid_verified BOOLEAN DEFAULT FALSE,
        plaid_idv_session_id TEXT,
        contract_signed BOOLEAN DEFAULT FALSE,
        overall_status TEXT DEFAULT 'Pending',
        notes TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS carrier_documents (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        carrier_compliance_id UUID NOT NULL,
        title TEXT NOT NULL,
        file_url TEXT NOT NULL,
        uploaded_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'carrier_documents_compliance_fk' AND table_name = 'carrier_documents'
        ) THEN
          ALTER TABLE carrier_documents
            ADD CONSTRAINT carrier_documents_compliance_fk
            FOREIGN KEY (carrier_compliance_id) REFERENCES carrier_compliance(id) ON DELETE CASCADE;
        END IF;
      END $$;
    `);
    await pool.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints
          WHERE constraint_name = 'carrier_compliance_carrier_fk' AND table_name = 'carrier_compliance'
        ) THEN
          BEGIN
            ALTER TABLE carrier_compliance
              ADD CONSTRAINT carrier_compliance_carrier_fk
              FOREIGN KEY (carrier_id) REFERENCES carriers(id) ON DELETE SET NULL;
          EXCEPTION WHEN others THEN
            NULL;
          END;
        END IF;
      END $$;
    `);
    await pool.query(`ALTER TABLE carrier_compliance ADD COLUMN IF NOT EXISTS nitro_id VARCHAR(9)`);
    await pool.query(`UPDATE carrier_compliance SET nitro_id = LPAD((FLOOR(RANDOM() * 900000000) + 100000000)::BIGINT::TEXT, 9, '0') WHERE nitro_id IS NULL`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS carrier_compliance_nitro_id_idx ON carrier_compliance(nitro_id) WHERE nitro_id IS NOT NULL`);
    await pool.query(`ALTER TABLE carrier_compliance ADD COLUMN IF NOT EXISTS nitroconnect_email TEXT`);
    await pool.query(`ALTER TABLE carrier_compliance ADD COLUMN IF NOT EXISTS nitroconnect_granted BOOLEAN DEFAULT FALSE`);
    console.log("Carrier compliance tables migration: OK");

    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS gate_pass_url TEXT`);

    // Stripe auto-debit columns
    await pool.query(`ALTER TABLE dealers ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT`);
    await pool.query(`ALTER TABLE dealers ADD COLUMN IF NOT EXISTS stripe_payment_method_id TEXT`);
    await pool.query(`ALTER TABLE dealers ADD COLUMN IF NOT EXISTS stripe_mandate_status TEXT`);
    await pool.query(`ALTER TABLE dealers ADD COLUMN IF NOT EXISTS stripe_pm_last4 TEXT`);
    await pool.query(`ALTER TABLE dealers ADD COLUMN IF NOT EXISTS stripe_pm_bank_name TEXT`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS scheduled_debit_at TIMESTAMP`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS auto_debit_status TEXT`);
    await pool.query(`ALTER TABLE orders ADD COLUMN IF NOT EXISTS auto_debit_error TEXT`);
    console.log("Stripe auto-debit columns migration: OK");
    await pool.query(`ALTER TABLE carrier_compliance ADD COLUMN IF NOT EXISTS plaid_idv_session_id TEXT`);

    // CRM tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_contacts (
        id SERIAL PRIMARY KEY,
        type VARCHAR(20) NOT NULL DEFAULT 'dealer',
        company_name TEXT NOT NULL,
        website TEXT,
        contact_name TEXT,
        email TEXT,
        phone TEXT,
        financial_contact TEXT,
        financial_contact_email TEXT,
        status TEXT NOT NULL DEFAULT 'New Prospect',
        address TEXT,
        city TEXT,
        province TEXT,
        notes TEXT,
        owned_by TEXT,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS address TEXT`);
    await pool.query(`ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS owned_by TEXT`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_activities (
        id SERIAL PRIMARY KEY,
        contact_id INTEGER NOT NULL,
        type VARCHAR(20) NOT NULL DEFAULT 'note',
        subject TEXT,
        body TEXT,
        direction VARCHAR(20) DEFAULT 'outbound',
        duration_minutes INTEGER,
        call_source VARCHAR(20) DEFAULT 'manual',
        zepto_message_id TEXT,
        email_status VARCHAR(30) DEFAULT 'pending',
        staff_name TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_email_templates (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        subject TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS crm_email_signatures (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        html_content TEXT NOT NULL DEFAULT '',
        is_default BOOLEAN DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    console.log("CRM tables migration: OK");

    // Haul.VIN Broker CRM tables
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_companies (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        dot TEXT,
        mc TEXT,
        address TEXT,
        logo_url TEXT,
        terms TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_users (
        id VARCHAR PRIMARY KEY DEFAULT gen_random_uuid()::text,
        company_id INTEGER NOT NULL,
        email TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'user',
        active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_teams (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        name TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_quote_sequence (
        id TEXT PRIMARY KEY DEFAULT 'main',
        current_value INTEGER NOT NULL DEFAULT 8900000
      )
    `);
    await pool.query(`INSERT INTO hv_quote_sequence (id, current_value) VALUES ('main', 8900000) ON CONFLICT DO NOTHING`);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_leads (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        quote_id TEXT NOT NULL,
        name TEXT,
        email TEXT,
        phone TEXT,
        pickup_address TEXT,
        pickup_city TEXT,
        pickup_state TEXT,
        pickup_zip TEXT,
        dropoff_address TEXT,
        dropoff_city TEXT,
        dropoff_state TEXT,
        dropoff_zip TEXT,
        ship_date TIMESTAMP,
        status TEXT NOT NULL DEFAULT 'new',
        kanban_status TEXT NOT NULL DEFAULT 'new_leads',
        assigned_to TEXT,
        notes TEXT,
        payment_type TEXT,
        carrier_cost NUMERIC,
        broker_fee NUMERIC,
        total_price NUMERIC,
        source TEXT DEFAULT 'manual',
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_lead_vehicles (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER NOT NULL,
        year TEXT,
        make TEXT,
        model TEXT,
        vin TEXT,
        operable BOOLEAN DEFAULT TRUE,
        size TEXT,
        carrier_cost NUMERIC,
        broker_fee NUMERIC,
        total_price NUMERIC,
        order_created BOOLEAN DEFAULT FALSE
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_lead_activities (
        id SERIAL PRIMARY KEY,
        lead_id INTEGER NOT NULL,
        type TEXT NOT NULL DEFAULT 'note',
        content TEXT,
        created_by TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS payment_data TEXT`);

    // Orders, Load Board, Carriers
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_orders (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        lead_id INTEGER,
        quote_id TEXT NOT NULL,
        order_number TEXT,
        status TEXT NOT NULL DEFAULT 'new',
        customer_name TEXT,
        customer_email TEXT,
        customer_phone TEXT,
        pickup_address TEXT, pickup_city TEXT, pickup_state TEXT, pickup_zip TEXT,
        dropoff_address TEXT, dropoff_city TEXT, dropoff_state TEXT, dropoff_zip TEXT,
        ship_date DATE,
        carrier_cost NUMERIC, broker_fee NUMERIC, total_price NUMERIC,
        payment_type TEXT, payment_data TEXT,
        signature_data TEXT, signature_ip TEXT, signed_at TIMESTAMP, contract_url TEXT,
        assigned_to TEXT,
        notes TEXT,
        carrier_id INTEGER,
        carrier_payment_amount NUMERIC,
        carrier_payment_terms TEXT,
        carrier_payment_method TEXT,
        dispatched_at TIMESTAMP,
        load_post_id INTEGER,
        created_at TIMESTAMP DEFAULT NOW(),
        updated_at TIMESTAMP DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_order_vehicles (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL,
        year TEXT, make TEXT, model TEXT, vin TEXT,
        operable BOOLEAN DEFAULT TRUE, size TEXT,
        carrier_cost NUMERIC, broker_fee NUMERIC, total_price NUMERIC
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_load_posts (
        id SERIAL PRIMARY KEY,
        order_id INTEGER NOT NULL,
        company_id INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'active',
        total_amount NUMERIC,
        payment_terms TEXT,
        payment_method TEXT,
        notes TEXT,
        posted_at TIMESTAMP DEFAULT NOW(),
        expires_at TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS hv_carriers (
        id SERIAL PRIMARY KEY,
        company_id INTEGER NOT NULL,
        dot TEXT, mc TEXT,
        name TEXT, address TEXT, phone TEXT,
        authority_status TEXT,
        created_at TIMESTAMP DEFAULT NOW()
      )
    `);
    // safe add columns if re-running on existing DB
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS order_number TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS carrier_id INTEGER`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS carrier_payment_amount NUMERIC`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS carrier_payment_terms TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS carrier_payment_method TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS dispatched_at TIMESTAMP`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS load_post_id INTEGER`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS pickup_date DATE`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS dropoff_date DATE`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS source TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS order_payments TEXT DEFAULT '[]'`);
    await pool.query(`ALTER TABLE hv_load_posts ADD COLUMN IF NOT EXISTS pickup_date DATE`);
    await pool.query(`ALTER TABLE hv_load_posts ADD COLUMN IF NOT EXISTS dropoff_date DATE`);
    await pool.query(`ALTER TABLE hv_load_posts ADD COLUMN IF NOT EXISTS lead_id INTEGER`);
    await pool.query(`ALTER TABLE hv_load_posts ADD COLUMN IF NOT EXISTS target TEXT NOT NULL DEFAULT 'ratescout'`);
    await pool.query(`ALTER TABLE hv_load_posts ALTER COLUMN order_id DROP NOT NULL`).catch(() => {});
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_sms_messages (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      lead_id INTEGER,
      phone TEXT NOT NULL,
      phone_normalized TEXT NOT NULL,
      direction TEXT NOT NULL,
      body TEXT NOT NULL,
      sent_by INTEGER,
      external_id TEXT,
      status TEXT DEFAULT 'sent',
      error TEXT,
      read_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW())`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_sms_messages_lead_idx ON hv_sms_messages(lead_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_sms_messages_phone_idx ON hv_sms_messages(company_id, phone_normalized)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_sms_messages_created_idx ON hv_sms_messages(company_id, created_at DESC)`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS hv_sms_messages_external_uniq ON hv_sms_messages(external_id) WHERE external_id IS NOT NULL`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMP`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS dispatch_source TEXT DEFAULT 'manual'`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS allowed_to_operate TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS insurance_on_file BOOLEAN DEFAULT FALSE`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS cargo_insurance BOOLEAN DEFAULT FALSE`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS total_power_units INTEGER`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS total_drivers INTEGER`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS city TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS state TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS zip TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS common_authority TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS contract_authority TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS notes TEXT`);
    await pool.query(`ALTER TABLE hv_carriers ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT NOW()`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_call_logs (
      id SERIAL PRIMARY KEY, company_id INTEGER NOT NULL, lead_id INTEGER NOT NULL,
      user_id INTEGER, outcome TEXT NOT NULL, notes TEXT, callback_at TIMESTAMP,
      duration_seconds INTEGER DEFAULT 0, created_at TIMESTAMP DEFAULT NOW())`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS last_called_at TIMESTAMP`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_vault_files (
      id SERIAL PRIMARY KEY, company_id INTEGER NOT NULL, year INTEGER NOT NULL,
      folder_path TEXT NOT NULL, filename TEXT NOT NULL, original_name TEXT,
      file_size INTEGER, mime_type TEXT, file_type TEXT DEFAULT 'other',
      order_id INTEGER, uploaded_by INTEGER, created_at TIMESTAMP DEFAULT NOW())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_vault_pins (
      id SERIAL PRIMARY KEY, company_id INTEGER NOT NULL UNIQUE,
      pin TEXT NOT NULL DEFAULT '1111', updated_at TIMESTAMP DEFAULT NOW())`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_accounting_entries (
      id SERIAL PRIMARY KEY, company_id INTEGER NOT NULL, order_id INTEGER,
      type TEXT NOT NULL DEFAULT 'payment_received',
      amount NUMERIC(10,2) NOT NULL DEFAULT 0, processing_fee NUMERIC(10,2) DEFAULT 0,
      reference TEXT, description TEXT, payment_method TEXT, payment_date DATE,
      status TEXT DEFAULT 'completed', notes TEXT, created_at TIMESTAMP DEFAULT NOW())`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS lead_source_id INTEGER`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS transport_type TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS notes TEXT`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_lead_sources (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      auth_key UUID NOT NULL DEFAULT gen_random_uuid(),
      description TEXT,
      active BOOLEAN DEFAULT TRUE,
      leads_count INTEGER DEFAULT 0,
      last_received_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    // ── RoadSync Pay columns ─────────────────────────────────────────────────
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_payee_id TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_load_id TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_transaction_id TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_payment_status TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_payment_method TEXT`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_payment_eta TIMESTAMPTZ`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS roadsync_amount NUMERIC(10,2)`);

    // ── Broker Settings (per-company branding, T&C, payments) ────────────────
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_broker_settings (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL UNIQUE,
      brand_color TEXT DEFAULT '#FF6633',
      logo_url TEXT,
      legal_name TEXT,
      mc_number TEXT,
      dot_number TEXT,
      phone TEXT,
      email TEXT,
      address_line TEXT,
      address_city TEXT,
      address_state TEXT,
      address_zip TEXT,
      terms_and_conditions TEXT,
      cc_surcharge_pct NUMERIC(5,2) DEFAULT 3.5,
      payment_methods TEXT,
      deposit_options TEXT,
      full_payment_options TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )`);

    // ── Booking Links (public token) ─────────────────────────────────────────
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_booking_links (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      lead_id INTEGER NOT NULL,
      token TEXT NOT NULL UNIQUE,
      sent_via TEXT,
      recipient_email TEXT,
      recipient_phone TEXT,
      viewed_count INTEGER DEFAULT 0,
      viewed_at TIMESTAMP,
      completed_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW(),
      expires_at TIMESTAMP
    )`);

    // ── Lead Booking-submitted columns ───────────────────────────────────────
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS pickup_contact_name TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS pickup_contact_phone TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS dropoff_contact_name TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS dropoff_contact_phone TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS payment_terms TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS signature_data TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS signature_ip TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS signed_at TIMESTAMP`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS booking_pdf_path TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS card_last4 TEXT`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS converted_at TIMESTAMP`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS viewed_at TIMESTAMP`);

    // ─── Settings v1.1: company profile, users permissions, teams, subscriptions, integrations, routing ───
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS phone TEXT`);
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS email TEXT`);
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS primary_first_name TEXT`);
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS primary_last_name TEXT`);
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS sales_email TEXT`);
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS dispatch_email TEXT`);

    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS permissions JSONB DEFAULT '{}'::jsonb`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS team_id INTEGER`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'available'`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS max_active_leads INTEGER`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS multiplier NUMERIC DEFAULT 1.0`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS commission_override TEXT`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS blocked BOOLEAN DEFAULT false`);
    await pool.query(`ALTER TABLE hv_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP`);

    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS team_lead_id VARCHAR`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS multiplier NUMERIC DEFAULT 1.0`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS monthly_quota INTEGER`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS leads_assigned INTEGER DEFAULT 0`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS priority BOOLEAN DEFAULT false`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS accept_overflow BOOLEAN DEFAULT true`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS commission_type TEXT`);
    await pool.query(`ALTER TABLE hv_teams ADD COLUMN IF NOT EXISTS commission_value NUMERIC`);

    await pool.query(`CREATE TABLE IF NOT EXISTS hv_subscriptions (
      company_id INTEGER PRIMARY KEY,
      plan_type TEXT DEFAULT 'starter',
      billing_period TEXT DEFAULT 'monthly',
      core_fee NUMERIC DEFAULT 0,
      additional_licenses INTEGER DEFAULT 0,
      per_license_fee NUMERIC DEFAULT 99,
      payment_type TEXT DEFAULT 'credit_card',
      next_payment_date DATE,
      next_payment_amount NUMERIC,
      updated_at TIMESTAMP DEFAULT NOW()
    )`);

    await pool.query(`CREATE TABLE IF NOT EXISTS hv_integrations (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      provider TEXT NOT NULL,
      config JSONB DEFAULT '{}'::jsonb,
      active BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(company_id, provider)
    )`);

    await pool.query(`CREATE TABLE IF NOT EXISTS hv_routing_settings (
      company_id INTEGER PRIMARY KEY,
      mode TEXT DEFAULT 'smart',
      overflow_behavior TEXT DEFAULT 'redistribute',
      source_rules JSONB DEFAULT '[]'::jsonb,
      geo_rules JSONB DEFAULT '[]'::jsonb,
      team_dist_method TEXT DEFAULT 'round_robin',
      updated_at TIMESTAMP DEFAULT NOW()
    )`);

    // ─── Tint insurance fields on leads & orders (broker-side) ───
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS insurance_quote_amount NUMERIC`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS insurance_sold_amount NUMERIC`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS insurance_added BOOLEAN DEFAULT false`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS insurance_quote_amount NUMERIC`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS insurance_sold_amount NUMERIC`);
    await pool.query(`ALTER TABLE hv_orders ADD COLUMN IF NOT EXISTS insurance_added BOOLEAN DEFAULT false`);

    // ─── Time-to-Lead (TTL) tracking ───
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS first_outreach_at TIMESTAMP`);
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS first_outreach_type TEXT`);
    // Backfill first_outreach_at from earliest contact activity for existing leads
    await pool.query(`
      UPDATE hv_leads l SET
        first_outreach_at = sub.first_at,
        first_outreach_type = sub.first_type
      FROM (
        SELECT lead_id,
               MIN(created_at) AS first_at,
               (ARRAY_AGG(type ORDER BY created_at ASC))[1] AS first_type
          FROM hv_lead_activities
         WHERE type IN ('call','sms','email')
         GROUP BY lead_id
      ) sub
      WHERE l.id = sub.lead_id AND l.first_outreach_at IS NULL
    `);

    // ─── Company timezone ───
    await pool.query(`ALTER TABLE hv_companies ADD COLUMN IF NOT EXISTS timezone TEXT DEFAULT 'America/New_York'`);
    await pool.query(`UPDATE hv_companies SET timezone='America/New_York' WHERE timezone IS NULL`);

    // ─── Reports module (April 2026): Lost-deal reason + per-source acquisition cost ───
    await pool.query(`ALTER TABLE hv_leads ADD COLUMN IF NOT EXISTS lost_reason TEXT`);
    await pool.query(`ALTER TABLE hv_lead_sources ADD COLUMN IF NOT EXISTS cost_monthly NUMERIC DEFAULT 0`);

    // ─── Fix dialer call-log user_id: hv_users.id is a UUID (varchar), so the
    // user_id column on hv_call_logs cannot stay INTEGER. Cast existing values
    // to text in-place; this preserves all rows and is a no-op on subsequent
    // boots (data_type check makes it idempotent). ─────────────────────────
    await pool.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name='hv_call_logs' AND column_name='user_id' AND data_type='integer'
        ) THEN
          ALTER TABLE hv_call_logs ALTER COLUMN user_id TYPE TEXT USING user_id::text;
        END IF;
      END$$;
    `);

    // ── Tasks (follow-ups, no-answer retries, closing calls) ─────────────────
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_tasks (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      lead_id INTEGER,
      assigned_to TEXT,
      created_by TEXT,
      type TEXT NOT NULL DEFAULT 'follow_up',
      status TEXT NOT NULL DEFAULT 'pending',
      due_at TIMESTAMP,
      notes TEXT,
      completed_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_tasks_company_idx ON hv_tasks(company_id, status, due_at)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_tasks_assigned_idx ON hv_tasks(assigned_to)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_tasks_lead_idx ON hv_tasks(lead_id)`);

    // ── Email templates (per-company, used by lead detail email messenger) ────
    await pool.query(`CREATE TABLE IF NOT EXISTS hv_email_templates (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      subject TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS hv_email_templates_company_idx ON hv_email_templates(company_id)`);

    console.log("Haul.VIN tables migration: OK");

    // =================== CARRIER TMS ===================
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_companies (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      mc_number TEXT,
      dot_number TEXT,
      email TEXT UNIQUE NOT NULL,
      phone TEXT,
      address TEXT,
      city TEXT,
      state TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_users (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL REFERENCES ct_companies(id),
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT DEFAULT 'admin',
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_trucks (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      year TEXT,
      make TEXT,
      model TEXT,
      vin TEXT,
      license_plate TEXT,
      plate_state TEXT,
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_drivers (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      license_number TEXT,
      license_state TEXT,
      truck_id INTEGER,
      pay_type TEXT DEFAULT 'commission',
      pay_rate NUMERIC(10,2),
      notes TEXT,
      active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_won_loads (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      source_load_id INTEGER,
      external_load_id TEXT,
      load_source TEXT DEFAULT 'internal',
      broker_name TEXT,
      broker_phone TEXT,
      broker_email TEXT,
      origin_city TEXT,
      origin_state TEXT,
      origin_address TEXT,
      origin_contact_name TEXT,
      origin_contact_phone TEXT,
      dest_city TEXT,
      dest_state TEXT,
      dest_address TEXT,
      dest_contact_name TEXT,
      dest_contact_phone TEXT,
      vehicle_year TEXT,
      vehicle_make TEXT,
      vehicle_model TEXT,
      vehicle_vin TEXT,
      amount NUMERIC(10,2),
      payment_terms TEXT DEFAULT 'NET30',
      status TEXT DEFAULT 'pending',
      truck_id INTEGER,
      driver_id INTEGER,
      notes TEXT,
      pickup_date DATE,
      delivery_date DATE,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_load_bids (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      load_post_id INTEGER,
      proposed_amount NUMERIC(10,2),
      original_amount NUMERIC(10,2),
      proposed_payment_terms TEXT,
      original_payment_terms TEXT,
      notes TEXT,
      status TEXT DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_primary_hauls (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      truck_id INTEGER,
      driver_id INTEGER,
      name TEXT,
      origin_city TEXT,
      origin_state TEXT,
      dest_city TEXT,
      dest_state TEXT,
      total_amount NUMERIC(10,2),
      fuel_cost NUMERIC(10,2),
      toll_cost NUMERIC(10,2),
      expected_arrival DATE,
      notes TEXT,
      status TEXT DEFAULT 'planning',
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_haul_loads (
      id SERIAL PRIMARY KEY,
      haul_id INTEGER NOT NULL,
      load_id INTEGER NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_fuel_entries (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      truck_id INTEGER NOT NULL,
      month INTEGER NOT NULL,
      year INTEGER NOT NULL,
      amount_usd NUMERIC(10,2),
      gallons NUMERIC(10,2),
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    // Runs (grouped orders)
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_runs (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS run_id INTEGER`);
    await pool.query(`ALTER TABLE ct_bols ADD COLUMN IF NOT EXISTS share_token TEXT`);
    await pool.query(`ALTER TABLE ct_accounting ADD COLUMN IF NOT EXISTS won_load_id INTEGER`);
    await pool.query(`ALTER TABLE ct_accounting ADD COLUMN IF NOT EXISTS run_id INTEGER`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_order_payments (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      won_load_id INTEGER NOT NULL,
      amount NUMERIC(10,2) NOT NULL,
      payment_method TEXT,
      payment_date DATE,
      reference TEXT,
      notes TEXT,
      is_fully_paid BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_bol_damages (
      id SERIAL PRIMARY KEY,
      bol_id INTEGER NOT NULL,
      zone TEXT NOT NULL,
      code TEXT NOT NULL,
      event_type TEXT DEFAULT 'pickup',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_bol_items (
      id SERIAL PRIMARY KEY,
      bol_id INTEGER NOT NULL,
      description TEXT NOT NULL,
      quantity INTEGER DEFAULT 1,
      unit_price NUMERIC(10,2),
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    // Ensure share_token exists and is populated for existing BOLs
    await pool.query(`UPDATE ct_bols SET share_token = gen_random_uuid()::text WHERE share_token IS NULL`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_inspection_photos (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      won_load_id INTEGER NOT NULL,
      type TEXT NOT NULL DEFAULT 'pickup',
      photo_data TEXT NOT NULL,
      filename TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_bols (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      won_load_id INTEGER NOT NULL,
      type TEXT NOT NULL DEFAULT 'pickup',
      customer_name TEXT,
      customer_signature TEXT,
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_location_updates (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      won_load_id INTEGER NOT NULL,
      lat NUMERIC(11,8) NOT NULL,
      lng NUMERIC(11,8) NOT NULL,
      updated_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_accounting (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      category TEXT,
      amount NUMERIC(10,2) NOT NULL,
      description TEXT,
      date DATE DEFAULT CURRENT_DATE,
      truck_id INTEGER,
      reference_id INTEGER,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    // Seed / reset CT demo account on every startup
    const ctDemoHash = await bcrypt.default.hash("AAA2026!", 10);
    const ctComp = await pool.query("SELECT id FROM ct_companies WHERE email='admin@aaaautotransport.com'");
    let ctCompanyId: number;
    if (ctComp.rows.length === 0) {
      const ins = await pool.query(
        "INSERT INTO ct_companies (name, mc_number, dot_number, email, phone) VALUES ($1,$2,$3,$4,$5) RETURNING id",
        ["AAA Auto Transport", "MC-789321", "DOT-456123", "admin@aaaautotransport.com", "416-555-0100"]
      );
      ctCompanyId = ins.rows[0].id;
      await pool.query(
        "INSERT INTO ct_users (company_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,'admin') ON CONFLICT (email) DO UPDATE SET password_hash=$4",
        [ctCompanyId, "Demo Admin", "admin@aaaautotransport.com", ctDemoHash]
      );
      console.log("CT demo account created");
    } else {
      ctCompanyId = ctComp.rows[0].id;
      await pool.query("UPDATE ct_users SET password_hash=$1 WHERE email='admin@aaaautotransport.com'", [ctDemoHash]);
      console.log("CT demo password updated");
    }

    // Seed / reset HV demo account on every startup
    const hvDemoHash = await bcrypt.default.hash("Admin2026!", 10);
    const hvUser = await pool.query("SELECT id FROM hv_users WHERE email='admin@abcautotransport.com'");
    if (hvUser.rows.length === 0) {
      const ins = await pool.query(
        "INSERT INTO hv_companies (name) VALUES ($1) RETURNING id",
        ["ABC Auto Transport"]
      );
      await pool.query(
        "INSERT INTO hv_users (company_id, name, email, password_hash, role) VALUES ($1,$2,$3,$4,'admin')",
        [ins.rows[0].id, "Demo Admin", "admin@abcautotransport.com", hvDemoHash]
      );
      console.log("HV demo account created");
    } else {
      await pool.query("UPDATE hv_users SET password_hash=$1 WHERE email='admin@abcautotransport.com'", [hvDemoHash]);
      console.log("HV demo password updated");
    }

    await pool.query(`ALTER TABLE ct_load_bids ADD COLUMN IF NOT EXISTS pickup_date DATE`);
    await pool.query(`ALTER TABLE ct_load_bids ADD COLUMN IF NOT EXISTS dropoff_date DATE`);
    await pool.query(`ALTER TABLE ct_load_bids ADD COLUMN IF NOT EXISTS bid_type TEXT DEFAULT 'offer'`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS unit_number TEXT`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS make TEXT`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS model TEXT`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS year TEXT`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS license_plate TEXT`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS name TEXT`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS primary_driver_id INTEGER`);
    await pool.query(`ALTER TABLE ct_drivers ADD COLUMN IF NOT EXISTS password_hash TEXT`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS bol_token TEXT`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMP`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS carrier_amount NUMERIC(10,2)`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS carrier_payment_terms TEXT`);
    await pool.query(`UPDATE ct_won_loads SET carrier_amount=amount, carrier_payment_terms=payment_terms WHERE carrier_amount IS NULL AND amount IS NOT NULL`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS distance_miles NUMERIC(8,1)`);
    await pool.query(`ALTER TABLE ct_won_loads ADD COLUMN IF NOT EXISTS broker_phone TEXT`);

    // ── Seed demo sample orders for the CT demo account ──────────────────────
    const existingDemoOrders = await pool.query(
      "SELECT id FROM ct_won_loads WHERE company_id=$1 AND external_load_id LIKE 'DEMO-%' LIMIT 1",
      [ctCompanyId]
    );
    if (existingDemoOrders.rows.length === 0) {
      // Insert a demo truck
      const demoTruck = await pool.query(
        `INSERT INTO ct_trucks (company_id, unit_number, name, make, model, year, license_plate)
         VALUES ($1,'AAA-101','Big Red Peterbilt','Peterbilt','389','2021','AAA-101') RETURNING id`,
        [ctCompanyId]
      );
      const truckId = demoTruck.rows[0].id;

      // Insert a demo driver
      const demoDriver = await pool.query(
        `INSERT INTO ct_drivers (company_id, name, license_number, phone, email)
         VALUES ($1,'James Wilson','DL-ON-445512','647-555-0192','j.wilson@aaaautotransport.com') RETURNING id`,
        [ctCompanyId]
      );
      const driverId = demoDriver.rows[0].id;

      // 4 sample won loads
      const sampleOrders = [
        {
          external_load_id: 'DEMO-001',
          order_number: 'AAA-20240412-001',
          broker_name: 'FastLane Brokers',
          broker_phone: '905-555-0181',
          broker_email: 'dispatch@fastlane.com',
          origin_city: 'Toronto', origin_state: 'ON',
          dest_city: 'Montreal', dest_state: 'QC',
          vehicle_year: '2022', vehicle_make: 'Toyota', vehicle_model: 'Camry',
          vehicle_vin: '4T1BF1FK5EU123456',
          amount: 1850.00, carrier_amount: 1850.00,
          payment_terms: 'NET30', carrier_payment_terms: 'NET30',
          distance_miles: 335.0,
          status: 'in_transit',
          truck_id: truckId, driver_id: driverId,
          pickup_date: '2024-04-10', delivery_date: '2024-04-14',
        },
        {
          external_load_id: 'DEMO-002',
          order_number: 'AAA-20240413-002',
          broker_name: 'National Auto Shippers',
          broker_phone: '416-555-0134',
          broker_email: 'ops@nationalautoshippers.com',
          origin_city: 'Calgary', origin_state: 'AB',
          dest_city: 'Vancouver', dest_state: 'BC',
          vehicle_year: '2023', vehicle_make: 'Ford', vehicle_model: 'F-150',
          vehicle_vin: '1FTFW1E50NFA12345',
          amount: 2400.00, carrier_amount: 2400.00,
          payment_terms: 'QUICK_PAY', carrier_payment_terms: 'QUICK_PAY',
          distance_miles: 604.0,
          status: 'assigned',
          truck_id: truckId, driver_id: driverId,
          pickup_date: '2024-04-15', delivery_date: '2024-04-18',
        },
        {
          external_load_id: 'DEMO-003',
          order_number: 'AAA-20240414-003',
          broker_name: 'Maple Leaf Transport',
          broker_phone: '613-555-0199',
          broker_email: 'loads@mapleleaf.ca',
          origin_city: 'Ottawa', origin_state: 'ON',
          dest_city: 'Halifax', dest_state: 'NS',
          vehicle_year: '2021', vehicle_make: 'Honda', vehicle_model: 'CR-V',
          vehicle_vin: '5J6RW2H81MA123456',
          amount: 3100.00, carrier_amount: 3100.00,
          payment_terms: 'NET15', carrier_payment_terms: 'NET15',
          distance_miles: 1285.0,
          status: 'pending',
          truck_id: null, driver_id: null,
          pickup_date: '2024-04-20', delivery_date: '2024-04-25',
        },
        {
          external_load_id: 'DEMO-004',
          order_number: 'AAA-20240401-004',
          broker_name: 'FastLane Brokers',
          broker_phone: '905-555-0181',
          broker_email: 'dispatch@fastlane.com',
          origin_city: 'Winnipeg', origin_state: 'MB',
          dest_city: 'Toronto', dest_state: 'ON',
          vehicle_year: '2020', vehicle_make: 'BMW', vehicle_model: '3 Series',
          vehicle_vin: 'WBA5R1C04LAH12345',
          amount: 2750.00, carrier_amount: 2750.00,
          payment_terms: 'NET30', carrier_payment_terms: 'NET30',
          distance_miles: 1515.0,
          status: 'delivered',
          truck_id: truckId, driver_id: driverId,
          pickup_date: '2024-03-28', delivery_date: '2024-04-02',
        },
      ];
      for (const o of sampleOrders) {
        await pool.query(
          `INSERT INTO ct_won_loads
            (company_id, external_load_id, load_source, broker_name, broker_phone, broker_email,
             origin_city, origin_state, dest_city, dest_state,
             vehicle_year, vehicle_make, vehicle_model, vehicle_vin,
             amount, carrier_amount, payment_terms, carrier_payment_terms,
             distance_miles, status, truck_id, driver_id,
             pickup_date, delivery_date)
           VALUES ($1,$2,'demo',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23)`,
          [ctCompanyId, o.external_load_id, o.broker_name, o.broker_phone, o.broker_email,
           o.origin_city, o.origin_state, o.dest_city, o.dest_state,
           o.vehicle_year, o.vehicle_make, o.vehicle_model, o.vehicle_vin,
           o.amount, o.carrier_amount, o.payment_terms, o.carrier_payment_terms,
           o.distance_miles, o.status, o.truck_id, o.driver_id,
           o.pickup_date, o.delivery_date]
        );
      }
      console.log("CT demo sample orders seeded");
    }
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_messages (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      load_post_id INTEGER,
      won_load_id INTEGER,
      sender_type TEXT NOT NULL,
      sender_id INTEGER NOT NULL,
      sender_name TEXT,
      message TEXT NOT NULL,
      read_by_carrier BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_samsara_settings (
      company_id INTEGER PRIMARY KEY,
      api_key TEXT,
      enabled BOOLEAN DEFAULT FALSE,
      last_sync_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS trailer_capacity_units INTEGER DEFAULT 9`);
    await pool.query(`ALTER TABLE ct_trucks ADD COLUMN IF NOT EXISTS trailer_length_ft NUMERIC(6,1) DEFAULT 135`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_truck_documents (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      truck_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      file_type TEXT,
      file_size INTEGER,
      file_data TEXT NOT NULL,
      uploaded_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_truck_tolls (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      truck_id INTEGER NOT NULL,
      amount NUMERIC(10,2) NOT NULL,
      location TEXT,
      toll_date DATE,
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    console.log("Carrier TMS tables migration: OK");

    // ── CT Extended Features ──────────────────────────────────────────────────
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_compliance_docs (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      doc_type TEXT NOT NULL,
      doc_name TEXT NOT NULL,
      file_data TEXT,
      file_name TEXT,
      expiry_date DATE,
      status TEXT DEFAULT 'valid',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_notifications (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT,
      data JSONB,
      is_read BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_load_messages (
      id SERIAL PRIMARY KEY,
      won_load_id INTEGER,
      source_load_id INTEGER,
      company_id INTEGER NOT NULL,
      sender_type TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_company TEXT,
      message TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    console.log("CT extended tables migration: OK");

    // ── CT Load Alerts (carrier-defined saved searches with notifications) ──
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_load_alerts (
      id SERIAL PRIMARY KEY,
      company_id INTEGER NOT NULL,
      user_id INTEGER,
      name TEXT,
      origin_city TEXT,
      origin_state TEXT,
      origin_zip TEXT,
      origin_lat NUMERIC(9,5),
      origin_lng NUMERIC(9,5),
      dest_city TEXT,
      dest_state TEXT,
      dest_zip TEXT,
      dest_lat NUMERIC(9,5),
      dest_lng NUMERIC(9,5),
      max_distance_mi INTEGER,
      min_payout NUMERIC(10,2),
      vehicle_type TEXT,
      expires_at TIMESTAMP,
      active BOOLEAN DEFAULT TRUE,
      last_match_at TIMESTAMP,
      match_count INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE INDEX IF NOT EXISTS ct_load_alerts_company_idx ON ct_load_alerts(company_id, active)`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ct_load_alert_matches (
      id SERIAL PRIMARY KEY,
      alert_id INTEGER NOT NULL,
      company_id INTEGER NOT NULL,
      load_post_id INTEGER NOT NULL,
      matched_at TIMESTAMP DEFAULT NOW(),
      seen BOOLEAN DEFAULT FALSE,
      dismissed BOOLEAN DEFAULT FALSE
    )`);
    await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS ct_load_alert_matches_unique_idx ON ct_load_alert_matches(alert_id, load_post_id)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS ct_load_alert_matches_company_idx ON ct_load_alert_matches(company_id, dismissed, seen)`);
    console.log("CT load alerts migration: OK");

    // ════════════════════════════════════════════════════════════════════════
    //  HLA — Haul.Vin Admin (platform-wide management portal)
    // ════════════════════════════════════════════════════════════════════════
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_admins (
      id SERIAL PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      active BOOLEAN DEFAULT true,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_user_plans (
      id SERIAL PRIMARY KEY,
      user_type TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      profile_type TEXT,
      ucr_verified BOOLEAN DEFAULT false,
      interstate BOOLEAN DEFAULT false,
      intrastate BOOLEAN DEFAULT false,
      billing_plan TEXT,
      plan_type TEXT DEFAULT 'monthly',
      core_fee NUMERIC DEFAULT 0,
      additional_users INTEGER DEFAULT 0,
      seat_fee NUMERIC DEFAULT 0,
      billing_date INTEGER DEFAULT 1,
      suspended BOOLEAN DEFAULT false,
      suspended_reason TEXT,
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW(),
      updated_at TIMESTAMP DEFAULT NOW(),
      UNIQUE(user_type, user_id)
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_payments (
      id SERIAL PRIMARY KEY,
      user_type TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      amount NUMERIC NOT NULL,
      status TEXT NOT NULL,
      transaction_date DATE,
      description TEXT,
      payment_type TEXT DEFAULT 'subscription',
      method TEXT,
      reference TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_documents (
      id SERIAL PRIMARY KEY,
      user_type TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      doc_type TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_data TEXT,
      mime_type TEXT,
      notes TEXT,
      uploaded_by INTEGER,
      uploaded_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_insurances (
      id SERIAL PRIMARY KEY,
      user_type TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      policy_number TEXT,
      provider TEXT,
      coverage_amount NUMERIC,
      bond_amount NUMERIC,
      expiration_date DATE,
      certificate_holder BOOLEAN DEFAULT false,
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_compliance_flags (
      id SERIAL PRIMARY KEY,
      user_type TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      flag_type TEXT NOT NULL,
      active BOOLEAN DEFAULT true,
      notes TEXT,
      created_by INTEGER,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_ratings (
      id SERIAL PRIMARY KEY,
      from_user_type TEXT NOT NULL,
      from_user_id INTEGER NOT NULL,
      to_user_type TEXT NOT NULL,
      to_user_id INTEGER NOT NULL,
      order_id INTEGER,
      communication INTEGER,
      payment INTEGER,
      transparency INTEGER,
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_market_iq (
      id SERIAL PRIMARY KEY,
      vehicle_year INTEGER,
      vehicle_make TEXT,
      vehicle_model TEXT,
      vehicle_type TEXT,
      operable BOOLEAN DEFAULT true,
      pickup_city TEXT,
      pickup_state TEXT,
      dropoff_city TEXT,
      dropoff_state TEXT,
      posted_date DATE,
      moved_date DATE,
      rate NUMERIC,
      status TEXT DEFAULT 'posted',
      broker_id INTEGER,
      broker_name TEXT,
      carrier_id INTEGER,
      carrier_name TEXT,
      source_order_id INTEGER,
      source_system TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    await pool.query(`CREATE TABLE IF NOT EXISTS hla_broker_onboarding (
      id SERIAL PRIMARY KEY,
      broker_id INTEGER NOT NULL,
      token TEXT UNIQUE NOT NULL,
      company_name TEXT,
      company_address TEXT,
      company_phone TEXT,
      company_email TEXT,
      contact_name TEXT,
      contact_email TEXT,
      contact_phone TEXT,
      dot_number TEXT,
      mc_number TEXT,
      logo_data TEXT,
      logo_mime TEXT,
      fmcsa_verified BOOLEAN DEFAULT FALSE,
      fmcsa_snapshot JSONB,
      plaid_session_id TEXT,
      plaid_verified BOOLEAN DEFAULT FALSE,
      status TEXT DEFAULT 'pending',
      submitted_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    )`);
    console.log("HLA tables migration: OK");

    // Seed default super admin
    const bcryptHla = await import('bcryptjs');
    const hlaSeed = await pool.query("SELECT id FROM hla_admins WHERE email='admin@haul.vin' LIMIT 1");
    if (hlaSeed.rows.length === 0) {
      const hash = await bcryptHla.default.hash('Haul2026!', 10);
      await pool.query(
        "INSERT INTO hla_admins (email, password_hash, name, role) VALUES ($1, $2, $3, $4)",
        ['admin@haul.vin', hash, 'Haul.Vin Super Admin', 'super_admin']
      );
      console.log("HLA: seeded default super admin (admin@haul.vin / Haul2026!)");
    }

    // ── RoadSync demo seed (45 loads for ABC Auto Transport) ─────────────────
    const hvDemoCo = await pool.query("SELECT id FROM hv_companies WHERE name='ABC Auto Transport' LIMIT 1");
    if (hvDemoCo.rows.length > 0) {
      const hvCid = hvDemoCo.rows[0].id;
      const existingRs = await pool.query("SELECT COUNT(*) FROM hv_orders WHERE company_id=$1 AND quote_id LIKE 'RS-%'", [hvCid]);
      if (parseInt(existingRs.rows[0].count) < 10) {
        const demoCarriers = [
          { name: "Eagle Transport LLC", mc: "MC-612791", dot: "2428196", phone: "3024567890" },
          { name: "SkyWay Auto Carriers", mc: "MC-782341", dot: "3521089", phone: "4025678901" },
          { name: "Premier Vehicle Logistics", mc: "MC-891234", dot: "4512307", phone: "5026789012" },
          { name: "Platinum Auto Haulers", mc: "MC-345678", dot: "5623418", phone: "6027890123" },
          { name: "Nationwide Car Carriers", mc: "MC-567890", dot: "6734529", phone: "7028901234" },
          { name: "Pacific Coast Auto Transport", mc: "MC-234567", dot: "7845630", phone: "8029012345" },
        ];
        const cids: number[] = [];
        for (const c of demoCarriers) {
          const ex = await pool.query("SELECT id FROM hv_carriers WHERE company_id=$1 AND mc=$2 LIMIT 1", [hvCid, c.mc]);
          if (ex.rows.length > 0) { cids.push(ex.rows[0].id); }
          else { const ins = await pool.query("INSERT INTO hv_carriers (company_id, name, mc, dot, phone) VALUES ($1,$2,$3,$4,$5) RETURNING id", [hvCid, c.name, c.mc, c.dot, c.phone]); cids.push(ins.rows[0].id); }
        }
        const dAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
        const dFwd = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
        const rsId = (pfx: string) => `${pfx}${Math.floor(100000 + Math.random() * 900000)}`;
        const seeds: Array<{ q:string;cust:string;pk_c:string;pk_s:string;dr_c:string;dr_s:string;veh:string;price:number;cpmt:number;ci:number;rss:string|null;rsm:string|null;rseta:Date|null;dAgo:number }> = [
          {q:"RS-1001",cust:"Michael Chen",pk_c:"Los Angeles",pk_s:"CA",dr_c:"Phoenix",dr_s:"AZ",veh:"2022 Tesla Model 3",price:850,cpmt:650,ci:0,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(10),dAgo:25},
          {q:"RS-1002",cust:"Sarah Johnson",pk_c:"Chicago",pk_s:"IL",dr_c:"Dallas",dr_s:"TX",veh:"2023 Ford F-150",price:1200,cpmt:950,ci:1,rss:"SETTLED",rsm:"ACH_SAME_DAY",rseta:dAgo(15),dAgo:30},
          {q:"RS-1003",cust:"Robert Williams",pk_c:"Miami",pk_s:"FL",dr_c:"New York",dr_s:"NY",veh:"2021 BMW X5",price:1450,cpmt:1100,ci:2,rss:"SETTLED",rsm:"ACH",rseta:dAgo(8),dAgo:22},
          {q:"RS-1004",cust:"Emily Davis",pk_c:"Seattle",pk_s:"WA",dr_c:"San Francisco",dr_s:"CA",veh:"2022 Toyota Camry",price:750,cpmt:580,ci:3,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(12),dAgo:27},
          {q:"RS-1005",cust:"James Wilson",pk_c:"Houston",pk_s:"TX",dr_c:"Denver",dr_s:"CO",veh:"2020 Chevrolet Corvette",price:1100,cpmt:850,ci:4,rss:"SETTLED",rsm:"PAPER_CHECK",rseta:dAgo(20),dAgo:38},
          {q:"RS-1006",cust:"Patricia Moore",pk_c:"Atlanta",pk_s:"GA",dr_c:"Nashville",dr_s:"TN",veh:"2023 Honda CR-V",price:620,cpmt:480,ci:5,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(7),dAgo:20},
          {q:"RS-1007",cust:"David Taylor",pk_c:"Boston",pk_s:"MA",dr_c:"Philadelphia",dr_s:"PA",veh:"2022 Mercedes S-Class",price:980,cpmt:750,ci:0,rss:"SETTLED",rsm:"ACH_SAME_DAY",rseta:dAgo(5),dAgo:18},
          {q:"RS-1008",cust:"Jennifer Anderson",pk_c:"Las Vegas",pk_s:"NV",dr_c:"Salt Lake City",dr_s:"UT",veh:"2021 RAM 1500",price:680,cpmt:520,ci:1,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(18),dAgo:35},
          {q:"RS-1009",cust:"Charles Thomas",pk_c:"Portland",pk_s:"OR",dr_c:"Los Angeles",dr_s:"CA",veh:"2023 Jeep Wrangler",price:920,cpmt:720,ci:2,rss:"SETTLED",rsm:"ACH",rseta:dAgo(25),dAgo:42},
          {q:"RS-1010",cust:"Margaret Jackson",pk_c:"Detroit",pk_s:"MI",dr_c:"Chicago",dr_s:"IL",veh:"2020 Ford Mustang",price:540,cpmt:420,ci:3,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(30),dAgo:48},
          {q:"RS-1011",cust:"Mark Harris",pk_c:"Minneapolis",pk_s:"MN",dr_c:"Kansas City",dr_s:"MO",veh:"2022 Hyundai Tucson",price:650,cpmt:500,ci:4,rss:"SETTLED",rsm:"ACH_SAME_DAY",rseta:dAgo(14),dAgo:29},
          {q:"RS-1012",cust:"Nancy Martinez",pk_c:"San Diego",pk_s:"CA",dr_c:"Las Vegas",dr_s:"NV",veh:"2021 Porsche 911",price:1350,cpmt:1050,ci:5,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(9),dAgo:23},
          {q:"RS-1013",cust:"Anthony Robinson",pk_c:"Washington",pk_s:"DC",dr_c:"Charlotte",dr_s:"NC",veh:"2023 Toyota 4Runner",price:720,cpmt:560,ci:0,rss:"SETTLED",rsm:"ACH",rseta:dAgo(22),dAgo:40},
          {q:"RS-1014",cust:"Lisa Clark",pk_c:"Austin",pk_s:"TX",dr_c:"New Orleans",dr_s:"LA",veh:"2022 Chevrolet Tahoe",price:780,cpmt:600,ci:1,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(6),dAgo:19},
          {q:"RS-1015",cust:"Kevin Lewis",pk_c:"Tampa",pk_s:"FL",dr_c:"Jacksonville",dr_s:"FL",veh:"2021 Kia Telluride",price:480,cpmt:380,ci:2,rss:"SETTLED",rsm:"PAPER_CHECK",rseta:dAgo(28),dAgo:45},
          {q:"RS-1016",cust:"Barbara Walker",pk_c:"Sacramento",pk_s:"CA",dr_c:"Portland",dr_s:"OR",veh:"2023 Subaru Outback",price:820,cpmt:640,ci:3,rss:"SETTLED",rsm:"ACH_SAME_DAY",rseta:dAgo(11),dAgo:25},
          {q:"RS-1017",cust:"Steven Hall",pk_c:"Columbus",pk_s:"OH",dr_c:"Pittsburgh",dr_s:"PA",veh:"2020 GMC Sierra",price:510,cpmt:400,ci:4,rss:"SETTLED",rsm:"ACH_NEXT_DAY",rseta:dAgo(17),dAgo:32},
          {q:"RS-1018",cust:"Susan Young",pk_c:"Indianapolis",pk_s:"IN",dr_c:"Louisville",dr_s:"KY",veh:"2022 Dodge Challenger",price:590,cpmt:460,ci:5,rss:"SETTLED",rsm:"ACH",rseta:dAgo(35),dAgo:52},
          {q:"RS-2001",cust:"Richard King",pk_c:"Phoenix",pk_s:"AZ",dr_c:"Denver",dr_s:"CO",veh:"2023 Tesla Model Y",price:950,cpmt:740,ci:0,rss:"SCHEDULED",rsm:"ACH_NEXT_DAY",rseta:dFwd(2),dAgo:12},
          {q:"RS-2002",cust:"Sandra Wright",pk_c:"Dallas",pk_s:"TX",dr_c:"Chicago",dr_s:"IL",veh:"2022 Land Rover Defender",price:1250,cpmt:980,ci:1,rss:"SCHEDULED",rsm:"ACH_SAME_DAY",rseta:dFwd(1),dAgo:8},
          {q:"RS-2003",cust:"George Green",pk_c:"New York",pk_s:"NY",dr_c:"Miami",dr_s:"FL",veh:"2021 Audi Q7",price:1380,cpmt:1080,ci:2,rss:"SCHEDULED",rsm:"ACH_NEXT_DAY",rseta:dFwd(3),dAgo:10},
          {q:"RS-2004",cust:"Helen Baker",pk_c:"San Francisco",pk_s:"CA",dr_c:"Seattle",dr_s:"WA",veh:"2023 Rivian R1T",price:1100,cpmt:860,ci:3,rss:"SCHEDULED",rsm:"ACH",rseta:dFwd(5),dAgo:14},
          {q:"RS-2005",cust:"Steven Adams",pk_c:"Denver",pk_s:"CO",dr_c:"Austin",dr_s:"TX",veh:"2022 Cadillac Escalade",price:1050,cpmt:820,ci:4,rss:"SCHEDULED",rsm:"ACH_NEXT_DAY",rseta:dFwd(2),dAgo:9},
          {q:"RS-2006",cust:"Donna Nelson",pk_c:"Charlotte",pk_s:"NC",dr_c:"Washington",dr_s:"DC",veh:"2023 BMW 5 Series",price:890,cpmt:700,ci:5,rss:"SCHEDULED",rsm:"ACH_SAME_DAY",rseta:dFwd(1),dAgo:7},
          {q:"RS-2007",cust:"Brian Carter",pk_c:"Nashville",pk_s:"TN",dr_c:"Atlanta",dr_s:"GA",veh:"2021 Ford Bronco",price:710,cpmt:560,ci:0,rss:"SCHEDULED",rsm:"ACH_NEXT_DAY",rseta:dFwd(3),dAgo:11},
          {q:"RS-2008",cust:"Cynthia Mitchell",pk_c:"Salt Lake City",pk_s:"UT",dr_c:"Las Vegas",dr_s:"NV",veh:"2022 Volkswagen Atlas",price:680,cpmt:530,ci:1,rss:"SCHEDULED",rsm:"ACH",rseta:dFwd(4),dAgo:9},
          {q:"RS-2009",cust:"Donald Perez",pk_c:"Kansas City",pk_s:"MO",dr_c:"St. Louis",dr_s:"MO",veh:"2023 Chevrolet Silverado",price:450,cpmt:360,ci:2,rss:"SCHEDULED",rsm:"ACH_NEXT_DAY",rseta:dFwd(2),dAgo:6},
          {q:"RS-2010",cust:"Amanda Roberts",pk_c:"New Orleans",pk_s:"LA",dr_c:"Houston",dr_s:"TX",veh:"2020 Lexus RX",price:780,cpmt:610,ci:3,rss:"SCHEDULED",rsm:"ACH_SAME_DAY",rseta:dFwd(1),dAgo:5},
          {q:"RS-2011",cust:"Larry Turner",pk_c:"Jacksonville",pk_s:"FL",dr_c:"Tampa",dr_s:"FL",veh:"2021 Honda Pilot",price:420,cpmt:330,ci:4,rss:"SCHEDULED",rsm:"ACH_NEXT_DAY",rseta:dFwd(3),dAgo:8},
          {q:"RS-2012",cust:"Stephanie Phillips",pk_c:"Pittsburgh",pk_s:"PA",dr_c:"Columbus",dr_s:"OH",veh:"2022 Toyota Tacoma",price:560,cpmt:440,ci:5,rss:"SCHEDULED",rsm:"ACH",rseta:dFwd(2),dAgo:7},
          {q:"RS-3001",cust:"Raymond Evans",pk_c:"Memphis",pk_s:"TN",dr_c:"Birmingham",dr_s:"AL",veh:"2023 Nissan Frontier",price:520,cpmt:410,ci:0,rss:"PENDING",rsm:"ACH_NEXT_DAY",rseta:dFwd(7),dAgo:5},
          {q:"RS-3002",cust:"Carolyn Edwards",pk_c:"Oklahoma City",pk_s:"OK",dr_c:"Dallas",dr_s:"TX",veh:"2021 Mazda CX-9",price:600,cpmt:470,ci:1,rss:"PENDING",rsm:"ACH_SAME_DAY",rseta:dFwd(7),dAgo:4},
          {q:"RS-3003",cust:"Walter Collins",pk_c:"Albuquerque",pk_s:"NM",dr_c:"Phoenix",dr_s:"AZ",veh:"2022 Ram 2500",price:750,cpmt:590,ci:2,rss:"PENDING",rsm:"ACH_NEXT_DAY",rseta:dFwd(10),dAgo:3},
          {q:"RS-3004",cust:"Christine Stewart",pk_c:"Raleigh",pk_s:"NC",dr_c:"Charleston",dr_s:"SC",veh:"2020 Audi A4",price:640,cpmt:500,ci:3,rss:"PENDING",rsm:"ACH",rseta:dFwd(14),dAgo:6},
          {q:"RS-3005",cust:"Henry Sanchez",pk_c:"Hartford",pk_s:"CT",dr_c:"Providence",dr_s:"RI",veh:"2023 Volkswagen ID.4",price:580,cpmt:455,ci:4,rss:"PENDING",rsm:"ACH_NEXT_DAY",rseta:dFwd(7),dAgo:2},
          {q:"RS-3006",cust:"Rachel Morris",pk_c:"Richmond",pk_s:"VA",dr_c:"Baltimore",dr_s:"MD",veh:"2021 Subaru Forester",price:490,cpmt:385,ci:5,rss:"PENDING",rsm:"ACH_SAME_DAY",rseta:dFwd(7),dAgo:3},
          {q:"RS-3007",cust:"Jonathan Rogers",pk_c:"Boise",pk_s:"ID",dr_c:"Portland",dr_s:"OR",veh:"2022 Ford Explorer",price:870,cpmt:680,ci:0,rss:"PENDING",rsm:"ACH_NEXT_DAY",rseta:dFwd(14),dAgo:5},
          {q:"RS-3008",cust:"Sharon Reed",pk_c:"Tucson",pk_s:"AZ",dr_c:"San Diego",dr_s:"CA",veh:"2020 Toyota Prius",price:720,cpmt:565,ci:1,rss:"PENDING",rsm:"ACH",rseta:dFwd(10),dAgo:4},
          {q:"RS-4001",cust:"Joshua Cook",pk_c:"Louisville",pk_s:"KY",dr_c:"Cincinnati",dr_s:"OH",veh:"2023 Honda Accord",price:430,cpmt:340,ci:2,rss:null,rsm:null,rseta:null,dAgo:2},
          {q:"RS-4002",cust:"Ashley Morgan",pk_c:"Omaha",pk_s:"NE",dr_c:"Des Moines",dr_s:"IA",veh:"2022 Kia Sorento",price:520,cpmt:410,ci:3,rss:null,rsm:null,rseta:null,dAgo:3},
          {q:"RS-4003",cust:"Ryan Bell",pk_c:"Madison",pk_s:"WI",dr_c:"Milwaukee",dr_s:"WI",veh:"2021 Chevrolet Equinox",price:380,cpmt:300,ci:4,rss:null,rsm:null,rseta:null,dAgo:1},
          {q:"RS-4004",cust:"Megan Murphy",pk_c:"Spokane",pk_s:"WA",dr_c:"Boise",dr_s:"ID",veh:"2023 Jeep Grand Cherokee",price:780,cpmt:615,ci:5,rss:null,rsm:null,rseta:null,dAgo:4},
          {q:"RS-4005",cust:"Justin Bailey",pk_c:"Fresno",pk_s:"CA",dr_c:"Sacramento",dr_s:"CA",veh:"2020 Ford Edge",price:420,cpmt:330,ci:0,rss:null,rsm:null,rseta:null,dAgo:2},
          {q:"RS-4006",cust:"Brittany Rivera",pk_c:"Anchorage",pk_s:"AK",dr_c:"Seattle",dr_s:"WA",veh:"2022 Toyota Land Cruiser",price:2400,cpmt:1900,ci:1,rss:null,rsm:null,rseta:null,dAgo:5},
          {q:"RS-4007",cust:"Dylan Cooper",pk_c:"Honolulu",pk_s:"HI",dr_c:"Los Angeles",dr_s:"CA",veh:"2021 Porsche Cayenne",price:3200,cpmt:2600,ci:2,rss:null,rsm:null,rseta:null,dAgo:3},
        ];
        for (const s of seeds) {
          const existing = await pool.query("SELECT id FROM hv_orders WHERE company_id=$1 AND quote_id=$2", [hvCid, s.q]);
          if (existing.rows.length > 0) continue;
          const isDelivered = ['SETTLED','SCHEDULED','PENDING'].includes(s.rss || '');
          const status = isDelivered ? 'delivered' : 'dispatched';
          const orderNum = `ORD-2026-${s.q.split('-')[1]}`;
          const carrier_id = cids[s.ci];
          const rsPayeeId = s.rss ? rsId('RS-PAY-') : null;
          const rsLoadId = s.rss ? rsId('RS-LOAD-') : null;
          const rsTxnId = s.rss === 'SETTLED' ? rsId('RS-TXN-') : null;
          const createdAt = dAgo(s.dAgo);
          const dispatchedAt = isDelivered ? dAgo(s.dAgo - 5) : null;
          const pickedUpAt = isDelivered ? dAgo(s.dAgo - 8) : null;
          const deliveredAt = isDelivered ? dAgo(s.dAgo - 12) : null;
          await pool.query(
            `INSERT INTO hv_orders (company_id, quote_id, order_number, status, customer_name,
             pickup_city, pickup_state, dropoff_city, dropoff_state, total_price,
             carrier_payment_amount, carrier_payment_terms, carrier_payment_method, carrier_id,
             roadsync_payee_id, roadsync_load_id, roadsync_transaction_id,
             roadsync_payment_status, roadsync_payment_method, roadsync_payment_eta, roadsync_amount,
             dispatched_at, picked_up_at, delivered_at, created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$25)`,
            [hvCid, s.q, orderNum, status, s.cust,
             s.pk_c, s.pk_s, s.dr_c, s.dr_s, s.price,
             s.cpmt, 'net_15', 'bank', carrier_id,
             rsPayeeId, rsLoadId, rsTxnId,
             s.rss, s.rsm, s.rseta, s.cpmt,
             dispatchedAt, pickedUpAt, deliveredAt, createdAt]
          );
        }
        console.log("RoadSync demo loads seeded: OK");
      }
    }

    pool.end();
  } catch (e) {
    console.log("Startup password rotation skipped:", (e as Error).message);
  }
})();

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  await seedAdminUser();
  await registerRoutes(httpServer, app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (process.env.NODE_ENV === "production") {
    serveStatic(app);
  } else {
    const { setupVite } = await import("./vite");
    await setupVite(httpServer, app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || "5000", 10);
  httpServer.listen(
    {
      port,
      host: "0.0.0.0",
      reusePort: true,
    },
    async () => {
      log(`serving on port ${port}`);
      importDialpadHistory();
      startAutoDebitProcessor();
      const { crmRetry } = await import("./crmRetry");
      crmRetry.startRetryLoop();

      if (process.env.HUBSPOT_API_KEY) {
        const { createHubSpotProvider } = await import("./hubspotProvider");
        const { setCrmProvider } = await import("./crmService");
        setCrmProvider(createHubSpotProvider());
        console.log("[HubSpot] Provider initialized");
      }
    },
  );
})();

async function startAutoDebitProcessor() {
  const processDebits = async () => {
    try {
      const { Pool } = await import("pg");
      const pool = new Pool({ connectionString: process.env.DATABASE_URL });
      const result = await pool.query(
        `SELECT o.id, o.order_number, o.dealer_id, o.platform_fee, o.bid_fee, o.carrier_payout,
                o.total, o.subtotal, o.scheduled_debit_at,
                d.stripe_customer_id, d.stripe_payment_method_id, d.company_name as dealer_name,
                COALESCE(d.province, 'ON') as dealer_province
         FROM orders o
         JOIN dealers d ON d.id::text = o.dealer_id::text
         WHERE o.auto_debit_status = 'scheduled'
           AND o.scheduled_debit_at <= NOW()
           AND d.stripe_customer_id IS NOT NULL
           AND d.stripe_payment_method_id IS NOT NULL`
      );
      if (result.rows.length > 0) {
        console.log(`[AutoDebit] Processing ${result.rows.length} scheduled debit(s)`);
        const { getUncachableStripeClient } = await import("./stripeClient");
        const stripe = await getUncachableStripeClient();
        const PROVINCE_TAX: Record<string, number> = {
          ON: 0.13, QC: 0.14975, BC: 0.12, AB: 0.05, SK: 0.11, MB: 0.12,
          NS: 0.14, NB: 0.15, PE: 0.15, NL: 0.15,
        };
        for (const order of result.rows) {
          try {
            await pool.query(`UPDATE orders SET auto_debit_status = 'processing' WHERE id = $1`, [order.id]);
            const transportRate = parseFloat(order.subtotal || order.total || 0);
            const platformFee = parseFloat(order.platform_fee || (transportRate <= 500 ? 5 : transportRate <= 1000 ? 8 : 10));
            const province = (order.dealer_province || "ON").toUpperCase().trim();
            const taxRate = PROVINCE_TAX[province] ?? 0.13;
            const dealerTotal = Math.round((transportRate + platformFee) * (1 + taxRate) * 100);
            const pi = await stripe.paymentIntents.create({
              amount: dealerTotal,
              currency: "cad",
              customer: order.stripe_customer_id,
              payment_method: order.stripe_payment_method_id,
              payment_method_types: ["acss_debit"],
              off_session: true,
              confirm: true,
              description: `Nitro Auto Transport – Order #${order.order_number}`,
              metadata: { orderId: order.id, orderNumber: order.order_number, dealerId: order.dealer_id, type: "auto_debit_96h" },
            });
            await pool.query(
              `UPDATE orders SET auto_debit_status = 'completed', payment_status = 'paid',
               stripe_payment_intent_id = $1, paid_at = NOW() WHERE id = $2`,
              [pi.id, order.id]
            );
            console.log(`[AutoDebit] Order #${order.order_number} charged $${(dealerTotal / 100).toFixed(2)} — PI: ${pi.id}`);
          } catch (err: any) {
            console.error(`[AutoDebit] Failed for order #${order.order_number}:`, err.message);
            await pool.query(
              `UPDATE orders SET auto_debit_status = 'failed', auto_debit_error = $1 WHERE id = $2`,
              [err.message?.slice(0, 500), order.id]
            );
          }
        }
      }
      pool.end();
    } catch (err: any) {
      console.error("[AutoDebit] Processor error:", err.message);
    }
  };
  processDebits();
  setInterval(processDebits, 5 * 60 * 1000);
  console.log("[AutoDebit] Processor started (every 5 minutes)");
}

async function importDialpadHistory() {
  if (!process.env.DIALPAD_API_KEY) return;
  try {
    const dialpadUsers = [
      { id: 6747752772149248, name: "Aun Sayyed" },
      { id: 6654017920049152, name: "Faaz Qureshi" },
    ];
    let imported = 0;
    for (const du of dialpadUsers) {
      try {
        const records = await fetchHistoricalCalls(du.id, du.name, 90);
        for (const record of records) {
          if (record.dialpadCallId) {
            const existing = await storage.findDialpadCallLogByCallId(record.dialpadCallId);
            if (existing) continue;
          }
          const lead = record.externalNumber ? await storage.findLeadByPhone(record.externalNumber) : undefined;
          record.leadId = lead?.id || null;
          await storage.addDialpadCallLog(record);
          imported++;
          if (lead) {
            const dur = record.duration || 0;
            const dStr = Math.floor(dur/60) > 0 ? `${Math.floor(dur/60)}m ${dur%60}s` : `${dur}s`;
            const dir = record.direction === "incoming" ? "Incoming" : "Outgoing";
            await storage.addLeadActivity(lead.id, {
              type: "dialpad_call",
              description: `[Dialpad ${dir} Call] ${du.name} — ${dStr}`,
              createdBy: `Dialpad (${du.name})`,
            });
          }
        }
      } catch (err: any) {
        console.error(`Dialpad import for ${du.name} failed:`, err.message);
      }
    }
    if (imported > 0) console.log(`Dialpad: imported ${imported} historical calls`);
    else console.log("Dialpad: no new calls to import");
  } catch (err: any) {
    console.error("Dialpad auto-import error:", err.message);
  }
}
