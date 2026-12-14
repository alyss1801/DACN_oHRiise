"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { backendApi } from "@/components/authenticated-application";
import type { MobileMailbox } from "@/lib/backend-demo/types";

export function useSharedMailbox(userId: string | undefined) {
  const [mail, setMail] = useState<MobileMailbox>();
  const [error, setError] = useState("");
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    if (!userId) return;
    const request = ++latest.current;
    try {
      const data = await backendApi<MobileMailbox>("mobile/mail");
      if (request === latest.current) { setMail(data); setError(""); }
    } catch (cause) {
      if (request === latest.current) setError((cause as Error).message);
    }
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    void refresh();
    const timer = window.setInterval(refresh, 2500);
    window.addEventListener("focus", refresh);
    return () => {
      latest.current++;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh, userId]);

  return { mail, error, refresh };
}
