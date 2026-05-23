import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { CalendarIcon, CheckCircle2, MapPin, Truck, ArrowRight, Plus, Minus, Car, Package, Clock, ChevronLeft, Loader2, DollarSign } from "lucide-react";
import { format } from "date-fns";

import { Button } from "@/components/ui/button";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { GooglePlacesAutocomplete } from "@/components/google-places-autocomplete";
import { type PriceCalculation } from "@shared/pricing-data";

const getDeliveryEstimate = (pickupHub: string, dropoffHub: string): string => {
  const sameHub = pickupHub === dropoffHub;
  const easternHubs = ['toronto', 'montreal', 'halifax', 'ottawa'];
  const westernHubs = ['winnipeg', 'saskatoon', 'regina', 'calgary', 'edmonton', 'vancouver'];
  
  if (sameHub) return "3-5 business days";
  
  const crossCountry = 
    (easternHubs.includes(pickupHub) && westernHubs.includes(dropoffHub)) ||
    (westernHubs.includes(pickupHub) && easternHubs.includes(dropoffHub));
  
  if (crossCountry) return "10-14 business days";
  
  return "5-7 business days";
};

const VEHICLE_TYPES = [
  { id: "sedan", label: "Sedan/Coupe", icon: Car, surcharge: 0 },
  { id: "suv", label: "SUV/Crossover", icon: Car, surcharge: 0 },
  { id: "minivan", label: "Minivan", icon: Truck, surcharge: 0 },
  { id: "pickup", label: "Pickup Truck", icon: Truck, surcharge: 300 },
  { id: "largesuv", label: "Large SUV", icon: Car, surcharge: 300 },
  { id: "van", label: "Van", icon: Truck, surcharge: 400 },
  { id: "largetruck", label: "Large Truck", icon: Truck, surcharge: 400 },
];

interface VehicleSelection {
  type: string;
  count: number;
}

const bookingFormSchema = z.object({
  year: z.string().min(4, "Year is required"),
  make: z.string().min(1, "Make is required"),
  model: z.string().min(1, "Model is required"),
  vin: z.string().optional().default(""),
  pickupAddress: z.string().min(5, "Full pickup address is required"),
  pickupContact: z.string().min(2, "Pickup contact name is required"),
  pickupContactPhone: z.string().min(10, "Pickup contact phone is required"),
  dropoffAddress: z.string().min(5, "Full drop-off address is required"),
  dropoffContact: z.string().min(2, "Drop-off contact name is required"),
  dropoffContactPhone: z.string().min(10, "Drop-off contact phone is required"),
});

export function QuoteCalculator() {
  const [step, setStep] = useState<"info" | "quote" | "booking" | "success">("info");
  const [pickupCity, setPickupCity] = useState("");
  const [dropoffCity, setDropoffCity] = useState("");
  const [shipDate, setShipDate] = useState<Date | undefined>();
  const [vehicles, setVehicles] = useState<VehicleSelection[]>([{ type: "sedan", count: 1 }]);
  const [customerName, setCustomerName] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [quoteId, setQuoteId] = useState<string | null>(null);
  const [priceCalculation, setPriceCalculation] = useState<PriceCalculation | null>(null);
  const [isCalculating, setIsCalculating] = useState(false);

  const form = useForm<z.infer<typeof bookingFormSchema>>({
    resolver: zodResolver(bookingFormSchema),
    defaultValues: {
      year: "",
      make: "",
      model: "",
      vin: "",
      pickupAddress: "",
      pickupContact: "",
      pickupContactPhone: "",
      dropoffAddress: "",
      dropoffContact: "",
      dropoffContactPhone: "",
    },
  });

  const totalVehicles = vehicles.reduce((sum, v) => sum + v.count, 0);

  const addVehicleType = (type: string) => {
    const existing = vehicles.find(v => v.type === type);
    if (existing) {
      setVehicles(vehicles.map(v => v.type === type ? { ...v, count: v.count + 1 } : v));
    } else {
      setVehicles([...vehicles, { type, count: 1 }]);
    }
  };

  const removeVehicle = (type: string) => {
    const existing = vehicles.find(v => v.type === type);
    if (existing && existing.count > 1) {
      setVehicles(vehicles.map(v => v.type === type ? { ...v, count: v.count - 1 } : v));
    } else {
      setVehicles(vehicles.filter(v => v.type !== type));
    }
  };

  const calculateTotalPrice = () => {
    if (!priceCalculation) return null;

    let totalBaseRate = 0;
    let totalVehicleSurcharge = 0;
    const pickupSurcharge = priceCalculation.pickupSurcharge || 0;
    const dropoffSurcharge = priceCalculation.dropoffSurcharge || 0;

    vehicles.forEach(vehicle => {
      const vType = VEHICLE_TYPES.find(t => t.id === vehicle.type);
      const surcharge = vType?.surcharge || 0;
      totalBaseRate += priceCalculation.baseRate * vehicle.count;
      totalVehicleSurcharge += surcharge * vehicle.count;
    });

    const subtotal = totalBaseRate + totalVehicleSurcharge + pickupSurcharge + dropoffSurcharge;
    const taxRate = priceCalculation.taxRate;
    const taxName = priceCalculation.taxName;
    const taxAmount = subtotal * taxRate;
    const processingFee = (subtotal + taxAmount) * 0.035;
    const total = subtotal + taxAmount + processingFee;

    return {
      subtotal,
      taxRate,
      taxName,
      taxAmount,
      processingFee,
      total,
      pickupSurcharge,
      dropoffSurcharge,
    };
  };

  const handleGetQuote = async () => {
    setFormError(null);

    if (!customerName.trim()) {
      setFormError("Please enter your full name");
      return;
    }
    if (!customerEmail.trim() || !customerEmail.includes("@")) {
      setFormError("Please enter a valid email address");
      return;
    }
    if (!customerPhone.trim() || customerPhone.length < 10) {
      setFormError("Please enter a valid phone number");
      return;
    }
    if (!pickupCity) {
      setFormError("Please select a pickup city");
      return;
    }
    if (!dropoffCity) {
      setFormError("Please select a delivery city");
      return;
    }
    if (!shipDate) {
      setFormError("Please select a preferred shipping date");
      return;
    }
    if (totalVehicles === 0) {
      setFormError("Please add at least one vehicle");
      return;
    }

    setIsCalculating(true);

    try {
      const mainVehicleType = vehicles[0]?.type || "sedan";
      const vType = VEHICLE_TYPES.find(t => t.id === mainVehicleType);
      const vehicleLabel = vType?.label || "Sedan";
      
      // Use API endpoint for pricing (includes distance-based fallback for unlisted cities)
      const priceResponse = await fetch("/api/calculate-price", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pickupCity,
          dropoffCity,
          vehicleType: vehicleLabel,
        }),
      });
      
      const priceData = await priceResponse.json();
      
      if (!priceResponse.ok || !priceData.supported) {
        setFormError("We don't currently service this route. Please contact us for a custom quote.");
        setIsCalculating(false);
        return;
      }

      const pricing = priceData.pricing;
      setPriceCalculation(pricing);

      let totalBaseRate = 0;
      let totalVehicleSurcharge = 0;
      const pickupSurcharge = pricing.pickupSurcharge || 0;
      const dropoffSurcharge = pricing.dropoffSurcharge || 0;

      vehicles.forEach(vehicle => {
        const vt = VEHICLE_TYPES.find(t => t.id === vehicle.type);
        const surcharge = vt?.surcharge || 0;
        totalBaseRate += pricing.baseRate * vehicle.count;
        totalVehicleSurcharge += surcharge * vehicle.count;
      });

      const subtotal = totalBaseRate + totalVehicleSurcharge + pickupSurcharge + dropoffSurcharge;
      const taxAmount = subtotal * pricing.taxRate;
      const processingFee = (subtotal + taxAmount) * 0.035;
      const total = subtotal + taxAmount + processingFee;

      const quoteResponse = await fetch("/api/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: customerName,
          email: customerEmail,
          phone: customerPhone,
          pickupCity,
          dropoffCity,
          shipDate: shipDate?.toISOString(),
          vehicleType: vehicles.map(v => `${v.count}x ${v.type}`).join(", "),
          subtotal: subtotal.toString(),
          taxAmount: taxAmount.toString(),
          processingFee: processingFee.toString(),
          total: total.toString(),
          isQuoteOnly: true,
        }),
      });

      if (quoteResponse.ok) {
        const data = await quoteResponse.json();
        setQuoteId(data.id);
      }

      setIsCalculating(false);
      setStep("quote");
    } catch (error) {
      console.error("Failed to get quote:", error);
      setFormError("An error occurred. Please try again.");
      setIsCalculating(false);
    }
  };

  const [isProcessingPayment, setIsProcessingPayment] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<any>(null);

  const onSubmitBooking = async (values: z.infer<typeof bookingFormSchema>) => {
    try {
      const priceTotals = calculateTotalPrice();
      if (!priceTotals) return;

      const payload = {
        ...values,
        name: customerName,
        email: customerEmail,
        phone: customerPhone,
        pickupCity,
        dropoffCity,
        shipDate: shipDate?.toISOString(),
        vehicleType: vehicles.map(v => `${v.count}x ${v.type}`).join(", "),
        subtotal: priceTotals.subtotal.toString(),
        taxAmount: priceTotals.taxAmount.toString(),
        processingFee: priceTotals.processingFee.toString(),
        total: priceTotals.total.toString(),
      };

      const response = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) throw new Error("Failed to submit order");
      
      const order = await response.json();
      setCreatedOrder(order);
      setStep("success");
    } catch (error) {
      console.error("Booking error:", error);
    }
  };

  const handlePayDeposit = async () => {
    if (!createdOrder) return;
    
    setIsProcessingPayment(true);
    try {
      const response = await fetch("/api/create-checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId: createdOrder.id,
          orderNumber: createdOrder.orderNumber,
          customerEmail: customerEmail,
          pickupCity,
          dropoffCity,
          total: createdOrder.total,
        }),
      });

      if (!response.ok) throw new Error("Failed to create checkout session");
      
      const { url } = await response.json();
      if (url) {
        window.open(url, '_blank');
        setIsProcessingPayment(false);
      }
    } catch (error) {
      console.error("Payment error:", error);
      setIsProcessingPayment(false);
    }
  };

  const deliveryEstimate = priceCalculation ? getDeliveryEstimate(priceCalculation.pickupHub, priceCalculation.dropoffHub) : "";
  const totals = calculateTotalPrice();

  // Step 1: Info Collection
  if (step === "info") {
    return (
      <div className="min-h-screen bg-gradient-to-b from-background to-muted/50 py-12 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-foreground mb-2">Get Your Instant Quote</h1>
            <p className="text-muted-foreground">Fill in your details below to receive your shipping quote</p>
          </div>

          <Card className="shadow-xl border-0">
            <CardHeader className="bg-green-600 text-white rounded-t-lg">
              <CardTitle className="flex items-center gap-2">
                <Package className="w-5 h-5" />
                Get Instant Price
              </CardTitle>
              <CardDescription className="text-green-100">
                Step 1 of 2 - Your Information
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6 space-y-6">
              {formError && (
                <div className="p-4 bg-red-50 dark:bg-red-950 border border-red-200 dark:border-red-800 rounded-lg text-red-600 dark:text-red-400 text-sm" data-testid="text-form-error">
                  {formError}
                </div>
              )}

              <div className="space-y-4">
                <h3 className="font-semibold text-foreground border-b pb-2">Contact Information</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="md:col-span-2">
                    <label className="block text-sm font-medium text-foreground mb-1">Full Name *</label>
                    <Input
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="John Smith"
                      className="h-11"
                      data-testid="input-customer-name"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">Email *</label>
                    <Input
                      value={customerEmail}
                      onChange={(e) => setCustomerEmail(e.target.value)}
                      placeholder="john@example.com"
                      type="email"
                      className="h-11"
                      data-testid="input-customer-email"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">Phone *</label>
                    <Input
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="(416) 555-0123"
                      className="h-11"
                      data-testid="input-customer-phone"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold text-foreground border-b pb-2">Route Details</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">Pickup City *</label>
                    <GooglePlacesAutocomplete
                      value={pickupCity}
                      onChange={(val) => setPickupCity(val)}
                      placeholder="Search any Canadian city..."
                      className="h-11"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-foreground mb-1">Delivery City *</label>
                    <GooglePlacesAutocomplete
                      value={dropoffCity}
                      onChange={(val) => setDropoffCity(val)}
                      placeholder="Search any Canadian city..."
                      className="h-11"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-medium text-foreground mb-1">Preferred Ship Date *</label>
                  <Popover>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={`w-full h-11 justify-start text-left font-normal ${!shipDate ? "text-muted-foreground" : ""}`}>
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {shipDate ? format(shipDate, "MMMM d, yyyy") : "Select shipping date"}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0">
                      <Calendar
                        mode="single"
                        selected={shipDate}
                        onSelect={setShipDate}
                        disabled={(date) => date < new Date()}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold text-foreground border-b pb-2">Vehicles ({totalVehicles} selected)</h3>
                <div className="space-y-3">
                  {VEHICLE_TYPES.map((vType) => {
                    const current = vehicles.find(v => v.type === vType.id);
                    const count = current?.count || 0;
                    return (
                      <div key={vType.id} className="flex items-center justify-between py-3 px-4 bg-muted/50 rounded-lg border">
                        <div className="flex items-center gap-3">
                          <vType.icon className="w-5 h-5 text-muted-foreground" />
                          <span className="font-medium">{vType.label}</span>
                          {vType.surcharge > 0 && (
                            <span className="text-xs text-muted-foreground">(+${vType.surcharge})</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="w-9 h-9 flex items-center justify-center rounded-lg border border-border bg-background hover:bg-muted disabled:opacity-50"
                            onClick={() => removeVehicle(vType.id)}
                            disabled={count === 0}
                            data-testid={`button-remove-${vType.id}`}
                          >
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="w-8 text-center font-bold text-lg" data-testid={`text-count-${vType.id}`}>{count}</span>
                          <button
                            type="button"
                            className="w-9 h-9 flex items-center justify-center rounded-lg border border-border bg-background hover:bg-muted"
                            onClick={() => addVehicleType(vType.id)}
                            data-testid={`button-add-${vType.id}`}
                          >
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="p-4 bg-green-50 dark:bg-green-950 rounded-lg border border-green-200 dark:border-green-800">
                <h4 className="font-semibold text-green-800 dark:text-green-200 mb-3">What's Included in Your Quote:</h4>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-green-700 dark:text-green-300">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    <span>Full door-to-door service</span>
                  </li>
                  <li className="flex items-center gap-2 text-green-700 dark:text-green-300">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    <span>Insurance included</span>
                  </li>
                  <li className="flex items-center gap-2 text-green-700 dark:text-green-300">
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                    <span>Place up to 100lbs of luggage</span>
                  </li>
                </ul>
              </div>

              <div className="p-4 bg-blue-50 dark:bg-blue-950 rounded-lg border border-blue-200 dark:border-blue-800">
                <div className="flex items-start gap-3">
                  <DollarSign className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-semibold text-blue-800 dark:text-blue-200">Save 3.5% Processing Fee!</h4>
                    <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">
                      Pay by <span className="font-semibold">EFT (Bank Transfer)</span> or <span className="font-semibold">E-Transfer</span> and save the 3.5% processing fee.
                    </p>
                  </div>
                </div>
              </div>

              <Button
                onClick={handleGetQuote}
                disabled={isCalculating}
                className="w-full h-14 text-lg bg-green-600 hover:bg-green-700"
                data-testid="button-get-quote"
              >
                {isCalculating ? (
                  <>
                    <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                    Calculating...
                  </>
                ) : (
                  <>
                    Get My Quote
                    <ArrowRight className="ml-2 h-5 w-5" />
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Step 2: Quote Results
  if (step === "quote") {
    return (
      <div className="min-h-screen bg-gradient-to-b from-background to-muted/50 py-12 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-foreground mb-2">Your Quote is Ready!</h1>
            <p className="text-muted-foreground">Here's your personalized shipping quote</p>
          </div>

          <Card className="shadow-xl border-0 mb-6">
            <CardHeader className="bg-green-600 text-white rounded-t-lg">
              <CardTitle className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5" />
                Quote Summary
              </CardTitle>
              <CardDescription className="text-green-100">
                {pickupCity} → {dropoffCity}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <div className="space-y-4">
                <div className="flex items-center gap-4 p-4 bg-muted/50 rounded-lg">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                      <MapPin className="w-4 h-4" />
                      <span className="text-sm">Route</span>
                    </div>
                    <p className="font-semibold">{pickupCity} → {dropoffCity}</p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 bg-muted/50 rounded-lg">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                      <Truck className="w-4 h-4" />
                      <span className="text-sm">Vehicles</span>
                    </div>
                    <p className="font-semibold">
                      {vehicles.map(v => {
                        const vType = VEHICLE_TYPES.find(t => t.id === v.type);
                        return `${v.count}x ${vType?.label || v.type}`;
                      }).join(", ")}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-4 p-4 bg-muted/50 rounded-lg">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-muted-foreground mb-1">
                      <Clock className="w-4 h-4" />
                      <span className="text-sm">Estimated Delivery</span>
                    </div>
                    <p className="font-semibold">{deliveryEstimate || "5-15 business days"}</p>
                  </div>
                </div>

                <div className="p-4 bg-green-50 dark:bg-green-950 rounded-lg border border-green-200 dark:border-green-800">
                  <h4 className="font-semibold text-green-800 dark:text-green-200 mb-3">What's Included:</h4>
                  <ul className="space-y-2">
                    <li className="flex items-center gap-2 text-green-700 dark:text-green-300">
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                      <span>Full door-to-door service</span>
                    </li>
                    <li className="flex items-center gap-2 text-green-700 dark:text-green-300">
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                      <span>Insurance included</span>
                    </li>
                    <li className="flex items-center gap-2 text-green-700 dark:text-green-300">
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                      <span>Place up to 100lbs of luggage</span>
                    </li>
                  </ul>
                </div>

                <div className="border-t pt-4 space-y-2">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Subtotal:</span>
                    <span>${totals?.subtotal.toFixed(2)} CAD</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Tax ({((totals?.taxRate || 0) * 100).toFixed(2)}%):</span>
                    <span>${totals?.taxAmount.toFixed(2)} CAD</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>Processing Fee (3.5%):</span>
                    <span>${totals?.processingFee.toFixed(2)} CAD</span>
                  </div>
                  <div className="flex justify-between text-xl font-bold pt-2 border-t">
                    <span>Total:</span>
                    <span className="text-green-600 dark:text-green-400">${totals?.total.toFixed(2)} CAD</span>
                  </div>
                </div>

                <div className="p-4 bg-blue-50 dark:bg-blue-950 rounded-lg border border-blue-200 dark:border-blue-800">
                  <div className="flex items-start gap-3">
                    <DollarSign className="w-5 h-5 text-blue-600 dark:text-blue-400 flex-shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-semibold text-blue-800 dark:text-blue-200">Save on Processing Fees!</h4>
                      <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">
                        Pay by <span className="font-semibold">EFT (Bank Transfer)</span> or <span className="font-semibold">E-Transfer</span> and save the 3.5% processing fee (${totals?.processingFee.toFixed(2)} CAD).
                      </p>
                      <p className="text-sm text-blue-600 dark:text-blue-400 mt-1">
                        Your total with EFT/E-Transfer: <span className="font-bold">${((totals?.subtotal || 0) + (totals?.taxAmount || 0)).toFixed(2)} CAD</span>
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <div className="flex gap-4">
            <Button
              variant="outline"
              onClick={() => setStep("info")}
              className="flex-1 h-12"
              data-testid="button-back"
            >
              <ChevronLeft className="mr-2 h-4 w-4" />
              Edit Details
            </Button>
            <Button
              onClick={() => setStep("booking")}
              className="flex-1 h-12 bg-green-600 hover:bg-green-700"
              data-testid="button-proceed-booking"
            >
              Proceed to Book
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </div>

          <p className="text-center text-sm text-muted-foreground mt-4">
            Your quote has been saved. We'll follow up via email if you don't complete booking.
          </p>
        </div>
      </div>
    );
  }

  // Step 3: Booking Details
  if (step === "booking") {
    return (
      <div className="min-h-screen bg-gradient-to-b from-background to-muted/50 py-12 px-4">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-foreground mb-2">Complete Your Booking</h1>
            <p className="text-muted-foreground">Fill in the vehicle and address details</p>
          </div>

          <Card className="shadow-xl border-0">
            <CardHeader className="bg-green-600 text-white rounded-t-lg">
              <CardTitle>Booking Details</CardTitle>
              <CardDescription className="text-green-100">
                Total: ${totals?.total.toFixed(2)} CAD
              </CardDescription>
            </CardHeader>
            <CardContent className="p-6">
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmitBooking)} className="space-y-6">
                  <div className="space-y-4">
                    <h3 className="font-semibold text-foreground border-b pb-2">Vehicle Details</h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <FormField control={form.control} name="year" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Year</FormLabel>
                          <FormControl><Input {...field} placeholder="2024" data-testid="input-year" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="make" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Make</FormLabel>
                          <FormControl><Input {...field} placeholder="Toyota" data-testid="input-make" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="model" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Model</FormLabel>
                          <FormControl><Input {...field} placeholder="Camry" data-testid="input-model" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="vin" render={({ field }) => (
                        <FormItem>
                          <FormLabel>VIN</FormLabel>
                          <FormControl><Input {...field} placeholder="VIN" data-testid="input-vin" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h3 className="font-semibold text-foreground border-b pb-2">Pickup Details</h3>
                    <FormField control={form.control} name="pickupAddress" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Full Address</FormLabel>
                        <FormControl><Input {...field} placeholder="123 Main St, City, Province, Postal Code" data-testid="input-pickup-address" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField control={form.control} name="pickupContact" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contact Name</FormLabel>
                          <FormControl><Input {...field} data-testid="input-pickup-contact" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="pickupContactPhone" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contact Phone</FormLabel>
                          <FormControl><Input {...field} data-testid="input-pickup-phone" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <h3 className="font-semibold text-foreground border-b pb-2">Drop-off Details</h3>
                    <FormField control={form.control} name="dropoffAddress" render={({ field }) => (
                      <FormItem>
                        <FormLabel>Full Address</FormLabel>
                        <FormControl><Input {...field} placeholder="456 Oak Ave, City, Province, Postal Code" data-testid="input-dropoff-address" /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <FormField control={form.control} name="dropoffContact" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contact Name</FormLabel>
                          <FormControl><Input {...field} data-testid="input-dropoff-contact" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <FormField control={form.control} name="dropoffContactPhone" render={({ field }) => (
                        <FormItem>
                          <FormLabel>Contact Phone</FormLabel>
                          <FormControl><Input {...field} data-testid="input-dropoff-phone" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                    </div>
                  </div>

                  <div className="flex gap-4 pt-4">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setStep("quote")}
                      className="flex-1 h-12"
                    >
                      <ChevronLeft className="mr-2 h-4 w-4" />
                      Back
                    </Button>
                    <Button
                      type="submit"
                      className="flex-1 h-12 bg-green-600 hover:bg-green-700"
                      data-testid="button-complete-booking"
                    >
                      Complete Booking
                    </Button>
                  </div>
                </form>
              </Form>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // Step 4: Success with Payment Option
  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/50 py-12 px-4">
      <div className="max-w-lg mx-auto text-center">
        <Card className="shadow-xl border-0">
          <CardContent className="p-12">
            <div className="w-20 h-20 bg-green-100 dark:bg-green-900 rounded-full flex items-center justify-center mx-auto mb-6">
              <CheckCircle2 className="w-10 h-10 text-green-600 dark:text-green-400" />
            </div>
            <h1 className="text-2xl font-bold text-foreground mb-4">Booking Submitted!</h1>
            <p className="text-muted-foreground mb-6">
              Thank you, {customerName}! Your vehicle transport booking has been received.
              {createdOrder?.orderNumber && (
                <span className="block mt-2 font-semibold">Order #{createdOrder.orderNumber}</span>
              )}
            </p>

            <div className="bg-green-50 dark:bg-green-950 border-2 border-green-200 dark:border-green-800 rounded-lg p-6 mb-6">
              <h3 className="font-bold text-lg text-green-800 dark:text-green-200 mb-2">
                <DollarSign className="w-5 h-5 inline mr-1" />
                Secure Your Booking
              </h3>
              <p className="text-green-700 dark:text-green-300 mb-4">
                Pay a <span className="font-bold">$100 refundable deposit</span> to confirm your booking and lock in your price.
              </p>
              <p className="text-sm text-green-600 dark:text-green-400 mb-4">
                100% refundable if you cancel before pickup is scheduled
              </p>
              <Button
                onClick={handlePayDeposit}
                disabled={isProcessingPayment}
                className="w-full bg-green-600 hover:bg-green-700 text-lg py-6"
                data-testid="button-pay-deposit"
              >
                {isProcessingPayment ? (
                  <>
                    <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                    Processing...
                  </>
                ) : (
                  <>
                    Pay $100 Deposit
                    <ArrowRight className="w-5 h-5 ml-2" />
                  </>
                )}
              </Button>
            </div>

            <div className="bg-muted/50 rounded-lg p-4 text-left mb-6">
              <p className="font-semibold mb-2">What happens next?</p>
              <ul className="text-sm text-muted-foreground space-y-1">
                <li>• After deposit, we'll send an agreement and invoice</li>
                <li>• Once signed and paid, we'll assign a carrier</li>
                <li>• You'll receive tracking updates via email</li>
              </ul>
            </div>

            <p className="text-sm text-muted-foreground mb-4">
              Or continue without paying now - we'll send payment details to {customerEmail}
            </p>

            <Button
              variant="outline"
              onClick={() => {
                setStep("info");
                setPickupCity("");
                setDropoffCity("");
                setCustomerName("");
                setCustomerEmail("");
                setCustomerPhone("");
                setVehicles([{ type: "sedan", count: 1 }]);
                setCreatedOrder(null);
              }}
              data-testid="button-new-quote"
            >
              Get Another Quote
            </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
