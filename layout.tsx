import { Link } from "wouter";
import { Truck, Phone, Menu, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";

export default function Layout({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <Link href="/">
            <a className="flex items-center gap-2 font-heading font-bold text-2xl tracking-tighter text-primary">
              <Truck className="h-8 w-8 text-accent" />
              <span>AUTO<span className="text-accent">LOGISTICS</span></span>
            </a>
          </Link>

          {/* Desktop Nav */}
          <nav className="hidden md:flex items-center gap-6">
            <Link href="/"><a className="text-sm font-medium hover:text-accent transition-colors">Home</a></Link>
            <Link href="/services"><a className="text-sm font-medium hover:text-accent transition-colors">Services</a></Link>
            <Link href="/about"><a className="text-sm font-medium hover:text-accent transition-colors">About Us</a></Link>
            <Link href="/contact"><a className="text-sm font-medium hover:text-accent transition-colors">Contact</a></Link>
            <Link href="/tracking"><a className="text-sm font-medium hover:text-accent transition-colors" data-testid="link-track-shipment">Track Shipment</a></Link>
            <Button className="bg-accent hover:bg-accent/90 text-white font-bold">
              GET A QUOTE
            </Button>
          </nav>

          {/* Mobile Nav */}
          <Sheet open={isOpen} onOpenChange={setIsOpen}>
            <SheetTrigger asChild className="md:hidden">
              <Button variant="ghost" size="icon">
                <Menu className="h-6 w-6" />
              </Button>
            </SheetTrigger>
            <SheetContent>
              <div className="flex flex-col gap-4 mt-8">
                <Link href="/"><a onClick={() => setIsOpen(false)} className="text-lg font-medium">Home</a></Link>
                <Link href="/services"><a onClick={() => setIsOpen(false)} className="text-lg font-medium">Services</a></Link>
                <Link href="/about"><a onClick={() => setIsOpen(false)} className="text-lg font-medium">About Us</a></Link>
                <Link href="/contact"><a onClick={() => setIsOpen(false)} className="text-lg font-medium">Contact</a></Link>
                <Link href="/tracking"><a onClick={() => setIsOpen(false)} className="text-lg font-medium" data-testid="link-track-shipment-mobile">Track Shipment</a></Link>
                <Button className="bg-accent hover:bg-accent/90 text-white w-full">GET A QUOTE</Button>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      <main className="flex-1">
        {children}
      </main>

      <footer className="bg-primary text-primary-foreground py-12">
        <div className="container mx-auto px-4">
          <div className="grid md:grid-cols-4 gap-8">
            <div>
              <div className="flex items-center gap-2 font-heading font-bold text-2xl tracking-tighter mb-4">
                <Truck className="h-6 w-6 text-accent" />
                <span>AUTO<span className="text-accent">LOGISTICS</span></span>
              </div>
              <p className="text-sm text-primary-foreground/60">
                Premium auto transport services across Canada. Reliable, fast, and secure vehicle shipping.
              </p>
            </div>
            <div>
              <h3 className="font-heading text-lg mb-4">Quick Links</h3>
              <ul className="space-y-2 text-sm text-primary-foreground/60">
                <li><Link href="/"><a className="hover:text-accent">Home</a></Link></li>
                <li><Link href="/services"><a className="hover:text-accent">Services</a></Link></li>
                <li><Link href="/tracking"><a className="hover:text-accent">Track Shipment</a></Link></li>
                <li><Link href="/contact"><a className="hover:text-accent">Contact</a></Link></li>
              </ul>
            </div>
            <div>
              <h3 className="font-heading text-lg mb-4">Contact</h3>
              <ul className="space-y-2 text-sm text-primary-foreground/60">
                <li className="flex items-center gap-2">
                  <Phone className="h-4 w-4" />
                  1-800-555-0123
                </li>
                <li>support@autologistics.com</li>
                <li>123 Transport Way, Toronto, ON</li>
              </ul>
            </div>
            <div>
              <h3 className="font-heading text-lg mb-4">Newsletter</h3>
              <div className="flex gap-2">
                <input 
                  type="email" 
                  placeholder="Enter your email" 
                  className="bg-primary-foreground/10 border-primary-foreground/20 rounded px-3 py-2 text-sm w-full"
                />
                <Button size="sm" className="bg-accent hover:bg-accent/90">Go</Button>
              </div>
            </div>
          </div>
          <div className="border-t border-primary-foreground/10 mt-12 pt-8 text-center text-sm text-primary-foreground/60">
            © 2024 AutoLogistics. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
}
