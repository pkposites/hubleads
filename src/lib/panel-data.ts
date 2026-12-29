import "server-only";
import { cache } from "react";
import { call } from "@/lib/db";
import type { SheetConfig } from "@/lib/sheet-columns";

// React cache is scoped to one server render; never cache tenant data across requests.
export const readSheetConfig = cache((token: string) =>
  call<SheetConfig>("lh_sheet_config", { p_token: token })
);
