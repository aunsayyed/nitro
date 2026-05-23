import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

const EVENT_TO_KEYS: Record<string, string[][]> = {
  "leads-updated": [["/api/leads"]],
  "orders-updated": [["/api/orders"]],
  "lead-detail-updated": [["/api/leads"]],
  "order-detail-updated": [["/api/orders"]],
};

export function useRealtimeSync() {
  const queryClient = useQueryClient();
  const esRef = useRef<EventSource | null>(null);
  const retryRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    let disposed = false;

    function connect() {
      if (disposed) return;
      const es = new EventSource("/api/events");
      esRef.current = es;

      es.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "connected") return;

          const keys = EVENT_TO_KEYS[data.type];
          if (keys) {
            keys.forEach((key) => {
              queryClient.invalidateQueries({ queryKey: key });
            });
          }

          if (data.type === "order-detail-updated" && data.orderId) {
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}`] });
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}/notes`] });
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}/tasks`] });
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}/vehicles`] });
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}/carrier-costs`] });
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}/service-costs`] });
            queryClient.invalidateQueries({ queryKey: [`/api/orders/${data.orderId}/shipment-legs`] });
          }

          if (data.type === "lead-detail-updated" && data.leadId) {
            queryClient.invalidateQueries({ queryKey: [`/api/leads/${data.leadId}/vehicles`] });
          }
        } catch {}
      };

      es.onerror = () => {
        es.close();
        esRef.current = null;
        if (!disposed) {
          retryRef.current = setTimeout(connect, 3000);
        }
      };
    }

    connect();

    return () => {
      disposed = true;
      esRef.current?.close();
      if (retryRef.current) clearTimeout(retryRef.current);
    };
  }, [queryClient]);
}
