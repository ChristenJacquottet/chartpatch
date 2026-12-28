import { permanentRedirect } from "next/navigation";

/** The example's old address. Links to it are still out there. */
export default function LiveboardPage() {
  permanentRedirect("/examples/patchboard");
}
