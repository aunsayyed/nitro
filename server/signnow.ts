import PDFDocument from "pdfkit";
import { Readable } from "stream";
import { getProvinceForCity, provinceTaxRates, provinceNames, type Province } from "@shared/pricing-data";

const SIGNNOW_API = "https://api.signnow.com";
const BRAND_COLOR_HEX = "#89bd23";
const LOGO_URL = "https://i.postimg.cc/50Y0CV2y/Untitled-design-2026-01-01T144154-628-1-1-removebg-preview.png";

function getToken(): string {
  const token = process.env.SIGNNOW_API_TOKEN;
  if (!token) throw new Error("SIGNNOW_API_TOKEN not configured");
  return token;
}

async function snFetch(path: string, options: RequestInit = {}): Promise<any> {
  const token = getToken();
  const url = `${SIGNNOW_API}${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
  if (!res.ok) {
    const text = await res.text();
    console.error(`SignNow API error ${res.status}: ${text}`);
    throw new Error(`SignNow API error: ${res.status} - ${text}`);
  }
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return res.json();
  }
  return res;
}

interface OrderData {
  id: string;
  orderNumber: string;
  name: string;
  email: string;
  phone: string;
  pickupCity: string;
  dropoffCity: string;
  pickupAddress?: string;
  dropoffAddress?: string;
  pickupContact?: string;
  pickupContactPhone?: string;
  dropoffContact?: string;
  dropoffContactPhone?: string;
  subtotal?: string;
  taxAmount?: string;
  total?: string;
  processingFee?: string;
  createdAt: string;
  billingAddress?: string;
  pickupDate?: string;
  pickupTime?: string;
  pickupNotes?: string;
  dropoffDate?: string;
  dropoffTime?: string;
  dropoffNotes?: string;
  vehicleType?: string;
  year?: string;
  make?: string;
  model?: string;
  vin?: string;
  vehicleOperable?: boolean;
  vehicleNotes?: string;
  contractPickupCity?: string;
  contractDropoffCity?: string;
  contractPickupAddress?: string;
  contractDropoffAddress?: string;
  contractTransportDesc?: string;
}

interface VehicleData {
  vehicleType?: string | null;
  year?: string | null;
  make?: string | null;
  model?: string | null;
  vin?: string | null;
  operable?: boolean | null;
  notes?: string | null;
  rate?: string | null;
}

function money(v: any): string {
  const n = parseFloat(v);
  return isNaN(n) ? "0.00" : n.toFixed(2);
}

const PROVINCE_CODES_LIST = ["AB","BC","MB","NB","NL","NS","NT","NU","ON","PE","QC","SK","YT"];
function stripProvinceCode(city: string): string {
  if (!city) return city;
  const parts = city.split(",").map(p => p.trim());
  if (parts.length >= 2 && PROVINCE_CODES_LIST.includes(parts[parts.length - 1].toUpperCase())) {
    return parts.slice(0, -1).join(", ");
  }
  return city;
}

function getDeliveryEstimate(distanceKm: number): string {
  if (distanceKm <= 0) return "";
  if (distanceKm < 1200) return "5–10 business days";
  if (distanceKm <= 3000) return "10–14 business days";
  return "21–28 business days";
}

async function calculateDistance(origin: string, destination: string): Promise<number> {
  try {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY;
    if (!apiKey) return 0;
    const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${encodeURIComponent(origin + ", Canada")}&destinations=${encodeURIComponent(destination + ", Canada")}&units=metric&key=${apiKey}`;
    const response = await fetch(url);
    const data = await response.json();
    if (data.status === "OK" && data.rows?.[0]?.elements?.[0]?.status === "OK") {
      return Math.round(data.rows[0].elements[0].distance.value / 1000);
    }
  } catch {}
  return 0;
}

async function fetchLogoBuffer(): Promise<Buffer | null> {
  try {
    const res = await fetch(LOGO_URL);
    if (!res.ok) return null;
    const arrayBuf = await res.arrayBuffer();
    return Buffer.from(arrayBuf);
  } catch {
    return null;
  }
}

export async function generateContractPDF(order: OrderData, vehicles: VehicleData[]): Promise<Buffer> {
  const effectivePickupCity = order.pickupCity || "";
  const effectiveDropoffCity = order.dropoffCity || "";
  const effectivePickupAddress = order.pickupAddress || "";
  const effectiveDropoffAddress = order.dropoffAddress || "";
  const [logoBuffer, distanceKm] = await Promise.all([
    fetchLogoBuffer(),
    calculateDistance(effectivePickupCity, effectiveDropoffCity),
  ]);
  const deliveryEstimate = getDeliveryEstimate(distanceKm);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margins: { top: 40, bottom: 40, left: 50, right: 50 } });
    const chunks: Buffer[] = [];

    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const pageW = 612;
    const leftM = 50;
    const rightM = 50;
    const contentW = pageW - leftM - rightM;
    const o = order as any;

    doc.fontSize(9).font("Helvetica");

    if (logoBuffer) {
      try {
        doc.image(logoBuffer, pageW / 2 - 75, 25, { width: 150, height: 55 });
        doc.y = 85;
      } catch {
        doc.fontSize(14).font("Helvetica-Bold").text("Nitro Auto Transport", leftM, 35, { align: "center", width: contentW });
        doc.y = 55;
      }
    } else {
      doc.fontSize(14).font("Helvetica-Bold").text("Nitro Auto Transport", leftM, 35, { align: "center", width: contentW });
      doc.y = 55;
    }

    doc.fontSize(7).font("Helvetica").fillColor("#444444")
      .text("300 - 231 Oak Park Blvd, Oakville, ON L6H 7S8 | 416-639-5999 | Sales@Nitroautotransport.com", leftM, doc.y, { align: "center", width: contentW });
    doc.moveDown(0.5);

    doc.fillColor("#000000");
    doc.fontSize(8).font("Helvetica-Bold").text(`Shipment Number: ${order.orderNumber}`, leftM);
    doc.fontSize(8).font("Helvetica").text(`Order Date: ${new Date(order.createdAt).toLocaleDateString("en-CA")}`, { align: "right" });
    doc.moveDown(0.3);

    doc.fontSize(12).font("Helvetica-Bold").text("Customer Order Form", { align: "center" });
    doc.moveDown(0.5);

    const sectionHeader = (title: string) => {
      const y = doc.y;
      doc.rect(leftM, y, contentW, 16).fill(BRAND_COLOR_HEX);
      doc.fontSize(9).font("Helvetica-Bold").fillColor("#ffffff").text(title, leftM + 6, y + 3);
      doc.fillColor("#000000");
      doc.y = y + 20;
    };

    const labelW = 140;
    const valueX = leftM + labelW + 10;
    const valueW = contentW - labelW - 10;

    const row = (label: string, value: string) => {
      if (!value) return;
      const y = doc.y;
      doc.fontSize(8).font("Helvetica-Bold").text(label, leftM + 6, y, { width: labelW });
      doc.fontSize(8.5).font("Helvetica").text(value, valueX, y, { width: valueW });
      const labelH = doc.heightOfString(label, { width: labelW, fontSize: 8 });
      const valueH = doc.heightOfString(value, { width: valueW, fontSize: 8.5 });
      doc.y = y + Math.max(labelH, valueH) + 3;
    };

    sectionHeader("SHIPPER INFO");
    row("NAME:", order.name);
    row("EMAIL:", order.email);
    row("PHONE:", order.phone);
    row("BILLING ADDRESS:", o.billingAddress || "");
    doc.moveDown(0.3);

    sectionHeader("COMMODITY INFO");
    const orderVehicle = { vehicleType: o.vehicleType || null, year: o.year || null, make: o.make || null, model: o.model || null, vin: o.vin || null, operable: o.vehicleOperable !== false, notes: o.vehicleNotes || null, rate: order.subtotal };
    const vList = [orderVehicle];
    vList.forEach((v, i) => {
      if (vList.length > 1) {
        doc.fontSize(8).font("Helvetica-Bold").fillColor(BRAND_COLOR_HEX).text(`Vehicle ${i + 1}`, leftM + 6, doc.y);
        doc.fillColor("#000000");
        doc.moveDown(0.15);
      }
      row("TYPE OF VEHICLE:", v.vehicleType || "");
      const ymm = [v.year, v.make, v.model].filter(Boolean).join(" ");
      row("YEAR / MAKE / MODEL:", ymm);
      row("VIN #:", v.vin || "");
      row("VEHICLE OPERABLE:", v.operable === false ? "No" : "Yes");
      if (v.notes) row("NOTES:", v.notes);
      doc.moveDown(0.15);
    });
    doc.moveDown(0.2);

    sectionHeader("RATE INFO");
    const dropProvince = getProvinceForCity(effectiveDropoffCity) as Province | null;
    const pickProvince = getProvinceForCity(effectivePickupCity);
    const taxInfo = dropProvince ? provinceTaxRates[dropProvince] : null;
    const taxLabel = taxInfo ? `${taxInfo.name} (${(taxInfo.rate * 100).toFixed(taxInfo.rate * 100 % 1 === 0 ? 0 : taxInfo.rate === 0.14975 ? 3 : 1)}%)` : "TAX";
    const dropProvName = dropProvince ? provinceNames[dropProvince] : "";
    const pickProvName = pickProvince ? provinceNames[pickProvince as Province] : "";
    const pickupDisplay = pickProvName ? `${stripProvinceCode(effectivePickupCity)}, ${pickProvName}` : effectivePickupCity;
    const dropoffDisplay = dropProvName ? `${stripProvinceCode(effectiveDropoffCity)}, ${dropProvName}` : effectiveDropoffCity;
    const tableTop = doc.y;
    const cols = [leftM + 4, leftM + 84, leftM + 280, leftM + 350, leftM + 410];
    const colW = [80, 196, 70, 60, 72];
    const headers = ["TYPE", "DESCRIPTION", "RATE", taxLabel, "TOTAL DUE"];

    doc.rect(leftM, tableTop - 2, contentW, 14).fill(BRAND_COLOR_HEX);
    headers.forEach((h, idx) => {
      doc.fontSize(7).font("Helvetica-Bold").fillColor("#ffffff").text(h, cols[idx], tableTop, { width: colW[idx] });
    });
    doc.fillColor("#000000");
    doc.y = tableTop + 16;

    vList.forEach((v, i) => {
      const y = doc.y;
      const ymm = [v.year, v.make, v.model].filter(Boolean).join(" ");
      const vRate = parseFloat(order.subtotal || "0") / vList.length;
      const transportDesc = (order as any).contractTransportDesc;
      const descLine = transportDesc || `${ymm} — ${pickupDisplay} → ${dropoffDisplay}`;
      doc.fontSize(8).font("Helvetica");
      doc.text(`Transport${vList.length > 1 ? " #" + (i + 1) : ""}`, cols[0], y, { width: colW[0] });
      doc.text(descLine, cols[1], y, { width: colW[1] });
      doc.text(`$${money(vRate)}`, cols[2], y, { width: colW[2] });
      if (i === 0) {
        doc.text(`$${money(order.taxAmount)}`, cols[3], y, { width: colW[3] });
        doc.text(`$${money(order.total)}`, cols[4], y, { width: colW[4] });
      }
      doc.y = y + 14;
    });

    if (vList.length > 1) {
      const y = doc.y;
      doc.font("Helvetica-Bold").fontSize(8);
      doc.text(`SUBTOTAL (${vList.length} vehicles)`, cols[0], y, { width: colW[0] + colW[1] + colW[2] - 10, align: "right" });
      doc.text(`$${money(order.subtotal)}`, cols[2], y, { width: colW[2] });
      doc.text(`$${money(order.taxAmount)}`, cols[3], y, { width: colW[3] });
      doc.text(`$${money(order.total)}`, cols[4], y, { width: colW[4] });
      doc.y = y + 14;
    }
    doc.moveDown(0.3);

    sectionHeader("PICK-UP INFORMATION");
    row("ADDRESS:", effectivePickupAddress);
    row("PICK-UP DATE:", o.pickupDate || "");
    row("PICK-UP TIME:", o.pickupTime || "");
    row("PICK-UP CONTACT:", order.pickupContact || "");
    row("PICK-UP PHONE #:", order.pickupContactPhone || "");
    if (o.pickupNotes) row("NOTES:", o.pickupNotes);
    doc.moveDown(0.3);

    sectionHeader("DROP-OFF INFORMATION");
    row("ADDRESS:", effectiveDropoffAddress);
    row("DROP-OFF DATE:", o.dropoffDate || "");
    row("DROP-OFF TIME:", o.dropoffTime || "");
    row("DROP-OFF CONTACT:", order.dropoffContact || "");
    row("DROP-OFF PHONE #:", order.dropoffContactPhone || "");
    if (o.dropoffNotes) row("NOTES:", o.dropoffNotes);
    doc.moveDown(0.3);

    if (deliveryEstimate) {
      sectionHeader("ESTIMATED DELIVERY TIME");
      row("ESTIMATED TRANSIT:", deliveryEstimate);
      if (distanceKm > 0) row("DISTANCE:", `${distanceKm.toLocaleString()} km`);
      doc.fontSize(6.5).font("Helvetica").fillColor("#666666").text(
        "Note: All pickup and delivery dates are estimates only and are not guaranteed. Actual transit times may vary based on carrier availability, weather, and routing.",
        leftM + 6, doc.y, { width: contentW - 12 }
      );
      doc.fillColor("#000000");
      doc.moveDown(0.3);
    }

    doc.moveDown(0.2);

    doc.fontSize(7).font("Helvetica").text(
      "By placing this order, the customer agrees to all terms and conditions outlined in Nitro Auto Transport's (Nitro Technologies Inc.) Service Agreement, as well as any specific instructions or notes detailed in this order form. The customer acknowledges and accepts that Nitro Auto Transport acts as a licensed broker and not a motor carrier, and will arrange transportation through an authorized and insured motor carrier.",
      leftM + 6, doc.y, { width: contentW - 12, align: "center" }
    );
    doc.moveDown(1);

    const sigY = doc.y + 5;
    const leftColX = leftM;
    const rightColX = pageW / 2 + 20;
    const sigBlockW = 210;

    doc.fontSize(9).font("Helvetica-Bold").text("Customer Acceptance", leftColX, sigY, { width: sigBlockW, align: "center" });
    doc.fontSize(9).font("Helvetica-Bold").text("Nitro Auto Transport Acceptance", rightColX, sigY, { width: sigBlockW, align: "center" });

    const lineY = sigY + 55;

    doc.moveTo(leftColX + 10, lineY).lineTo(leftColX + sigBlockW - 10, lineY).stroke();
    doc.fontSize(7).font("Helvetica").text("Signature", leftColX, lineY + 4, { width: sigBlockW, align: "center" });
    doc.fontSize(7.5).font("Helvetica").text("Name: ________________________", leftColX, lineY + 20, { width: sigBlockW, align: "center" });
    doc.fontSize(7.5).font("Helvetica").text("Date: ________________________", leftColX, lineY + 34, { width: sigBlockW, align: "center" });

    doc.moveTo(rightColX + 10, lineY).lineTo(rightColX + sigBlockW - 10, lineY).stroke();
    doc.fontSize(7).font("Helvetica").text("Signature", rightColX, lineY + 4, { width: sigBlockW, align: "center" });
    doc.fontSize(7.5).font("Helvetica").text("Name: ________________________", rightColX, lineY + 20, { width: sigBlockW, align: "center" });
    doc.fontSize(7.5).font("Helvetica").text("Date: ________________________", rightColX, lineY + 34, { width: sigBlockW, align: "center" });

    doc.y = lineY + 55;

    doc.addPage();

    if (logoBuffer) {
      try {
        doc.image(logoBuffer, pageW / 2 - 75, doc.y, { width: 150, height: 55 });
        doc.moveDown(3);
      } catch {
        doc.fontSize(12).font("Helvetica-Bold").text("Nitro Auto Transport", { align: "center" });
      }
    } else {
      doc.fontSize(12).font("Helvetica-Bold").text("Nitro Auto Transport", { align: "center" });
    }
    doc.fontSize(10).font("Helvetica-Bold").text("Service Agreement", { align: "center" });
    doc.fontSize(7.5).font("Helvetica").fillColor("#555555").text("(Nitro Technologies Inc.)", { align: "center" });
    doc.fillColor("#000000");
    doc.moveDown(0.8);

    const saSection = (title: string) => {
      if (doc.y > 700) doc.addPage();
      doc.moveDown(0.25);
      doc.fontSize(8.5).font("Helvetica-Bold").fillColor("#4a6d12").text(title);
      doc.fillColor("#000000");
      doc.moveDown(0.15);
    };

    const saText = (text: string) => {
      doc.fontSize(7).font("Helvetica").text(text, { align: "justify" });
      doc.moveDown(0.1);
    };

    saSection("1. Agreement and Acceptance");
    saText('By placing an order with Nitro Auto Transport, the Customer acknowledges and agrees to all terms and conditions contained herein and in any related documentation or communication provided by Nitro Auto Transport. This Agreement constitutes a binding contract between the Customer and Nitro Technologies Inc., hereinafter referred to as "Nitro Auto Transport."');
    saText("For shipments to or from the United States, services may be facilitated through Nitro Transport Group LLC, the U.S. affiliate of Nitro Auto Transport.");

    saSection("2. Scope of Services");
    saText("Nitro Auto Transport acts solely as a vehicle transport broker, arranging for the transportation of vehicles through licensed and insured third-party motor carriers and, where applicable, rail and ferry operators.");
    saText("Transportation services may involve one or more delivery methods, including but not limited to: tow trucks, single or multi-car haulers, rail transport, ferry transport, and/or drive-away services.");
    saText('"Door-to-door" service refers to delivery to or from a location reasonably accessible by a carrier\'s equipment. If the specified pickup or delivery address is inaccessible, the Customer agrees to meet the carrier at the nearest safe and legally accessible location.');

    saSection("3. Drive-Away Services");
    saText("In certain circumstances, Nitro Auto Transport may arrange a drive-away service, whereby an authorized representative physically drives the vehicle to facilitate transportation. If the Customer consents to such service:");
    saText("Insurance Coverage \u2014 If the vehicle is properly plated and legally registered, the Customer's existing automobile insurance policy shall remain the primary insurance coverage during the drive-away portion. If the vehicle is not plated or not legally registered, Nitro Auto Transport shall operate the vehicle using applicable service plates, and Nitro Auto Transport's insurance policy shall apply.");
    saText("Fuel Requirements \u2014 The Customer is responsible for ensuring the vehicle has sufficient fuel. If fuel must be added during transit, the Customer agrees to reimburse Nitro Auto Transport for the cost of fuel plus an administrative fee of $20.00.");
    saText("Breakdowns and Mechanical Failure \u2014 In the event of a mechanical breakdown during a drive-away service, the Customer shall be solely responsible for all costs required to safely secure, store, and transport the vehicle.");
    saText("Tickets and Tolls \u2014 Nitro Auto Transport's authorized drivers are responsible for traffic tickets and toll charges incurred during the drive-away service while the vehicle is under their control.");

    saSection("4. Vehicle Condition and Inspection");
    saText("The condition of the vehicle shall be documented at pickup and delivery through a Bill of Lading (BOL) and/or vehicle inspection report. Any pre-existing damage must be clearly noted on the BOL prior to shipment. The Customer is strongly encouraged to be present at both pickup and delivery to inspect the vehicle.");

    saSection("5. Insurance Coverage During Transport");
    saText("By Truck: Vehicles transported by truck are covered under the contracted motor carrier's cargo insurance policy. Coverage limits typically range from CAD $50,000 to $250,000.");
    saText("By Rail: Vehicles transported by rail are insured in accordance with the applicable rail carrier's insurance policies.");
    saText("Exclusions \u2013 Personal Belongings: Personal belongings placed inside the vehicle are transported entirely at the Customer's risk.");

    saSection("6. Claims and Damages");
    saText("All damage claims must be submitted in writing within a reasonable time following delivery and must include supporting photographic and/or video evidence, as well as a copy of the final Bill of Lading noting the alleged damage. Neither Nitro Auto Transport, the motor carrier, nor any subcontracted service provider shall be liable for: mechanical issues, wear and tear, damage resulting from acts of God, weather conditions, road debris, windshield chips/cracks caused by road debris on an open carrier, or damage not noted on the BOL at delivery.");

    saSection("7. Vehicle Operability");
    saText("The Customer is required to accurately disclose the vehicle's operational condition prior to dispatch. If a vehicle is found to be inoperable at pickup and not disclosed in writing prior to dispatch: the carrier may refuse to load or transport the vehicle; a dispatch penalty of CAD $350.00 shall be charged.");

    saSection("8. Customer Availability");
    saText("The Customer should be present at both pickup and delivery. Failure to appear at the scheduled pickup time may result in a no-show fee of CAD $250.00. If the Customer is unavailable at delivery, the carrier may leave the vehicle at a secure and accessible location, and delivery shall be deemed complete.");

    saSection("9. Delays and Limitation of Liability");
    saText("All pickup and delivery dates are estimates only and are not guaranteed. Nitro Auto Transport shall not be liable for delivery delays of up to twenty (20) calendar days. For delays exceeding twenty (20) calendar days, compensation shall not exceed a maximum refund of CAD $500.00.");

    saSection("10. Force Majeure");
    saText("Nitro Auto Transport shall not be liable for any failure or delay arising from events beyond its reasonable control, including but not limited to: acts of God, severe weather, natural disasters, pandemics, government actions, border delays, labor strikes, mechanical failures, accidents, road closures, acts of terrorism, war, or civil unrest.");

    saSection("11. Cancellations and Refunds");
    saText("Once an order is confirmed, it is considered booked. Cancellations made ten (10) calendar days or more prior to the scheduled pickup date may be eligible for a refund, subject to a CAD $500.00 cancellation fee. Cancellations made within nine (9) calendar days of pickup, or after pickup has occurred, are non-refundable. Approved refunds will be processed within ten (10) business days to the original method of payment.");
    saText("Nitro Auto Transport reserves the right to cancel any order at its discretion for reasons including fraudulent activity, unreasonable demands, or inaccessible locations. In such cases, liability shall be limited to the refund of any prepaid amounts.");

    saSection("12. Payment Terms");
    saText("A non-refundable deposit may be required at the time of booking. The remaining balance is due upon delivery unless otherwise arranged in writing. Accepted payment methods include credit card, e-Transfer, wire transfer, or certified cheque.");

    saSection("13. Governing Law");
    saText("This Agreement shall be governed by and construed in accordance with the laws of the Province of Ontario, Canada. Any disputes arising under this Agreement shall be resolved in the courts of Ontario.");

    saSection("14. Limitation of Liability");
    saText("In no event shall Nitro Auto Transport's total liability under this Agreement exceed the total amount paid by the Customer for the specific shipment in question. Nitro Auto Transport shall not be liable for any indirect, incidental, special, or consequential damages.");

    saSection("15. Entire Agreement");
    saText("This Agreement, together with any related order forms, constitutes the entire agreement between the Customer and Nitro Auto Transport. No modification shall be effective unless made in writing and signed by both parties.");

    doc.end();
  });
}

export async function uploadDocumentToSignNow(pdfBuffer: Buffer, filename: string): Promise<string> {
  const token = getToken();
  const boundary = "----FormBoundary" + Date.now();

  const header = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`;
  const footer = `\r\n--${boundary}--\r\n`;

  const headerBuf = Buffer.from(header, "utf-8");
  const footerBuf = Buffer.from(footer, "utf-8");
  const body = Buffer.concat([headerBuf, pdfBuffer, footerBuf]);

  const res = await fetch(`${SIGNNOW_API}/document`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": `multipart/form-data; boundary=${boundary}`,
    },
    body,
  });

  if (!res.ok) {
    const text = await res.text();
    console.error("SignNow upload error:", text);
    throw new Error(`SignNow upload failed: ${res.status}`);
  }

  const data = await res.json() as any;
  console.log("SignNow document uploaded:", data.id);
  return data.id;
}

export async function addSignatureFields(documentId: string): Promise<any> {
  const docInfo = await snFetch(`/document/${documentId}`);

  const pageHeight = docInfo.pages?.[0]?.height || 792;
  const pageWidth = docInfo.pages?.[0]?.width || 612;

  const roles = docInfo.roles || [];
  let signerRole = roles.find((r: any) => r.name === "Signer 1") || roles[0];

  if (!signerRole) {
    const fieldsPayload = {
      fields: [
        {
          x: 56,
          y: pageHeight - 230,
          width: 180,
          height: 40,
          page_number: 0,
          role: "Signer 1",
          required: true,
          type: "signature",
          label: "Customer Signature",
        },
        {
          x: 56,
          y: pageHeight - 180,
          width: 180,
          height: 16,
          page_number: 0,
          role: "Signer 1",
          required: true,
          type: "text",
          label: "Customer Name",
          prefilled_text: "",
        },
        {
          x: 56,
          y: pageHeight - 155,
          width: 120,
          height: 16,
          page_number: 0,
          role: "Signer 1",
          required: true,
          type: "text",
          label: "Date",
          prefilled_text: "",
        },
      ],
    };
    await snFetch(`/document/${documentId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(fieldsPayload),
    });

    const updatedDoc = await snFetch(`/document/${documentId}`);
    return updatedDoc;
  }

  return docInfo;
}

export async function createEmbeddedInvite(
  documentId: string,
  signerEmail: string,
  signerName: string,
  redirectUri?: string
): Promise<{ inviteId: string; signingLink: string }> {
  const docInfo = await snFetch(`/document/${documentId}`);
  const roles = docInfo.roles || [];
  const signerRole = roles.find((r: any) => r.name === "Signer 1") || roles[0];

  if (!signerRole) {
    throw new Error("No signer role found on document. Fields may not have been added correctly.");
  }

  const invitePayload = {
    invites: [
      {
        email: signerEmail,
        role_id: signerRole.unique_id,
        order: 1,
        auth_method: "none",
        prefill_signature_name: signerName,
        ...(redirectUri ? { redirect_uri: redirectUri } : {}),
      },
    ],
  };

  const inviteRes = await snFetch(`/v2/documents/${documentId}/embedded-invites`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(invitePayload),
  });

  const inviteId = inviteRes.data?.[0]?.id;
  if (!inviteId) {
    console.error("Invite response:", JSON.stringify(inviteRes));
    throw new Error("Failed to create embedded invite - no invite ID returned");
  }

  const linkRes = await snFetch(`/v2/documents/${documentId}/embedded-invites/${inviteId}/link`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ link_expiration: 45, auth_method: "none" }),
  });

  const signingLink = linkRes.data?.link;
  if (!signingLink) {
    console.error("Link response:", JSON.stringify(linkRes));
    throw new Error("Failed to generate signing link");
  }

  return { inviteId, signingLink };
}

export async function getDocumentStatus(documentId: string): Promise<{ status: string; isSigned: boolean; signingLink?: string }> {
  const doc = await snFetch(`/document/${documentId}`);
  const fieldInvites = doc.field_invites || [];
  const allSigned = fieldInvites.length > 0 && fieldInvites.every((inv: any) => inv.status === "fulfilled");
  const isSigned = allSigned || doc.status === "completed";

  let signingLink: string | undefined;
  if (!isSigned) {
    try {
      const roles = doc.roles || [];
      const signerRole = roles.find((r: any) => r.name === "Signer 1") || roles[0];
      if (signerRole) {
        const existingInvites = doc.field_invites || [];
        const pendingInvite = existingInvites.find((inv: any) => inv.status !== "fulfilled");

        if (pendingInvite?.id) {
          try {
            const linkRes = await snFetch(`/v2/documents/${documentId}/embedded-invites/${pendingInvite.id}/link`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ link_expiration: 45, auth_method: "none" }),
            });
            signingLink = linkRes.data?.link;
          } catch {}
        }

        if (!signingLink) {
          const signerEmail = pendingInvite?.email || "customer@placeholder.com";
          const signerName = pendingInvite?.signer_name || "Customer";
          const invitePayload = {
            invites: [{
              email: signerEmail,
              role_id: signerRole.unique_id,
              order: 1,
              auth_method: "none",
              prefill_signature_name: signerName,
            }],
          };
          const inviteRes = await snFetch(`/v2/documents/${documentId}/embedded-invites`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(invitePayload),
          });
          const inviteId = inviteRes.data?.[0]?.id;
          if (inviteId) {
            const linkRes = await snFetch(`/v2/documents/${documentId}/embedded-invites/${inviteId}/link`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ link_expiration: 45, auth_method: "none" }),
            });
            signingLink = linkRes.data?.link;
          }
        }
      }
    } catch (err) {
      console.error("Failed to regenerate signing link:", err);
    }
  }

  return {
    status: doc.status || "unknown",
    isSigned,
    ...(signingLink ? { signingLink } : {}),
  };
}

export async function downloadSignedDocument(documentId: string): Promise<Buffer> {
  const token = getToken();
  const res = await fetch(`${SIGNNOW_API}/document/${documentId}/download?type=collapsed`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(`Download failed: ${res.status}`);
  }
  const arrayBuf = await res.arrayBuffer();
  return Buffer.from(arrayBuf);
}
