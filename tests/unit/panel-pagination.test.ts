import { describe, expect, it } from "vitest";
import { pageBounds, pageNumber, LEADS_PAGE_SIZE, CRM_PAGE_SIZE } from "@/lib/panel-pagination";

describe("pagination of lead lists", () => {
  it("rejects invalid or unbounded values", () => {
    for (const value of [undefined, "", "-1", "1.1", "Infinity", "1e7", "00000000"]) expect(pageNumber(value)).toBe(1);
    expect(pageNumber("9999999")).toBe(100000);
    expect(pageNumber("3")).toBe(3);
  });
  it("never claims to display absent leads", () => {
    expect(pageBounds(0, 4, LEADS_PAGE_SIZE)).toEqual({pages:1,page:1,start:0,end:0});
    expect(pageBounds(105, 9, LEADS_PAGE_SIZE)).toEqual({pages:3,page:3,start:101,end:105});
    expect(pageBounds(13, 2, CRM_PAGE_SIZE)).toEqual({pages:2,page:2,start:13,end:13});
  });
});
