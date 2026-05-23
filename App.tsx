import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

// Nitro Quote Pro / Broker CRM only
import BrokerLogin from "@/pages/broker/broker-login";
import BrokerSignup from "@/pages/broker/broker-signup";
import BrokerDashboard from "@/pages/broker/broker-dashboard";
import BrokerSettings from "@/pages/broker/broker-settings";
import BrokerLeads from "@/pages/broker/broker-leads";
import BrokerLeadDetail from "@/pages/broker/broker-lead-detail";
import BrokerTasks from "@/pages/broker/broker-tasks";
import BrokerCommissions from "@/pages/broker/broker-commissions";
import BrokerReports from "@/pages/broker/broker-reports";
import BrokerOrders from "@/pages/broker/broker-orders";
import BrokerOrderDetail from "@/pages/broker/broker-order-detail";
import BrokerDispatch from "@/pages/broker/broker-dispatch";
import BrokerMarketing from "@/pages/broker/broker-marketing";
import BrokerCarriers from "@/pages/broker/broker-carriers";
import BrokerDialer from "@/pages/broker/broker-dialer";
import BrokerSms from "@/pages/broker/broker-sms";
import BrokerMarketIQ from "@/pages/broker/broker-market-iq";
import BrokerVault from "@/pages/broker/broker-vault";
import BrokerAccounting from "@/pages/broker/broker-accounting";
import BrokerPayments from "@/pages/broker/broker-payments";

function Router() {
  return (
    <Switch>
      <Route path="/" component={() => <Redirect to="/broker/login" />} />
      <Route path="/login" component={BrokerLogin} />
      <Route path="/signup" component={BrokerSignup} />
      <Route path="/broker/login" component={BrokerLogin} />
      <Route path="/broker/signup" component={BrokerSignup} />
      <Route path="/broker/dashboard" component={BrokerDashboard} />
      <Route path="/broker/settings" component={BrokerSettings} />
      <Route path="/broker/leads/:id" component={BrokerLeadDetail} />
      <Route path="/broker/leads" component={BrokerLeads} />
      <Route path="/broker/tasks" component={BrokerTasks} />
      <Route path="/broker/commissions" component={BrokerCommissions} />
      <Route path="/broker/reports" component={BrokerReports} />
      <Route path="/broker/orders/:id" component={BrokerOrderDetail} />
      <Route path="/broker/orders" component={BrokerOrders} />
      <Route path="/broker/dispatch" component={BrokerDispatch} />
      <Route path="/broker/marketing" component={BrokerMarketing} />
      <Route path="/broker/carriers" component={BrokerCarriers} />
      <Route path="/broker/dialer" component={BrokerDialer} />
      <Route path="/broker/sms" component={BrokerSms} />
      <Route path="/broker/market-iq" component={BrokerMarketIQ} />
      <Route path="/broker/vault" component={BrokerVault} />
      <Route path="/broker/accounting" component={BrokerAccounting} />
      <Route path="/broker/payments" component={BrokerPayments} />
      <Route component={NotFound} />
    </Switch>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
