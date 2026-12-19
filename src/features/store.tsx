import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { seed, type Demo } from "@/lib/demo";
import { toast } from "sonner";
const Context = createContext<{
  data: Demo;
  setData: React.Dispatch<React.SetStateAction<Demo>>;
  ready: boolean;
} | null>(null);
export function DemoProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Demo>(() => seed());
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("kasirku-demo-v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed.settings &&
          [
            "products",
            "sales",
            "customers",
            "suppliers",
            "users",
            "purchases",
            "movements",
            "cash",
            "shifts",
            "counts",
            "held",
            "categories",
            "units",
          ].every((key) => Array.isArray(parsed[key]))
        )
          setData(parsed);
      }
    } catch {
      toast.error("Data tersimpan tidak dapat dibaca. Data demo awal digunakan.");
    }
    setReady(true);
  }, []);
  useEffect(() => {
    if (ready)
      try {
        localStorage.setItem("kasirku-demo-v1", JSON.stringify(data));
      } catch {
        toast.error(
          "Penyimpanan perangkat penuh atau tidak tersedia. Perubahan saat ini belum tersimpan setelah refresh.",
          { id: "storage-error" },
        );
      }
  }, [data, ready]);
  return <Context.Provider value={{ data, setData, ready }}>{children}</Context.Provider>;
}
export function useDemo() {
  const value = useContext(Context);
  if (!value) throw new Error("DemoProvider diperlukan");
  return value;
}
