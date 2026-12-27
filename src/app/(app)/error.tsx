"use client";
import { useEffect } from "react";
import { Oops } from "@/components/Oops";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <Oops title="Something went wrong" text="This page couldn't load. Trying again often fixes it." href="/ask" label="Go to Ask" retry={retry} />;
}
