"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { session } from "../lib/api";
import { Spinner } from "../components/ui";

/** Raíz: envía al panel si hay sesión, o al inicio de sesión. */
export default function Home() {
  const router = useRouter();

  useEffect(() => {
    router.replace(session.user ? "/panel" : "/login");
  }, [router]);

  return (
    <div className="grid min-h-screen place-items-center">
      <Spinner className="size-6 text-brand-deep" />
    </div>
  );
}
