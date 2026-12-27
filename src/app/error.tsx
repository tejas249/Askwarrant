"use client";
import { useEffect } from "react";
import { Oops } from "@/components/Oops";

export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <main className="oops-page"><Oops title="Something went wrong" text="This page couldn't load. Trying again often fixes it." href="/" label="Go to the home page" retry={retry} /></main>;
}
