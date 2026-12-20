import { NextResponse } from "next/server";
import { availableProviders } from "@/lib/llm";
import { guestPreviewProviderCapability } from "@/lib/guestPreviewConfig";
import { retentionDays } from "@/lib/privacy";

export async function GET() {
  const guestPreview = guestPreviewProviderCapability();
  return NextResponse.json({
    providers: availableProviders(),
    guestPreviewEnabled: guestPreview.enabled,
    guestPreview,
    // Public already (the Privacy page renders it): lets the project list say
    // when an unedited project is deleted.
    retentionDays: retentionDays(),
  });
}
