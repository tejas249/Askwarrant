"use client";
import { Trash2 } from "@/components/icons";

export function DeleteButton({ id }: { id: string }) {
  return (
    <button className="icon ghost" title="Delete document" aria-label="Delete document" onClick={async () => {
      if (!confirm("Delete this document and all its chunks?")) return;
      await fetch(`/api/documents/${id}`, { method: "DELETE" }); location.reload();
    }}><Trash2 size={15} /></button>
  );
}
