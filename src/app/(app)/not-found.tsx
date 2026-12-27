import { Oops } from "@/components/Oops";

/** Deliberately the same for a missing page and one this person may not see. */
export default function NotFound() {
  return <Oops title="Not found" text="It may have been deleted, or you may not have access to it." href="/documents" label="Go to your documents" />;
}
