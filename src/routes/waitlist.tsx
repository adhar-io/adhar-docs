import { createFileRoute } from "@tanstack/react-router";
import Waitlist from "@/pages/Waitlist";

export const Route = createFileRoute("/waitlist")({
  head: () => ({
    meta: [
      { title: "Join the Adhar Cloud waitlist" },
      {
        name: "description",
        content: "Adhar Cloud is the open-source Adhar platform, hosted and run for you. Join the waitlist to hear when it opens.",
      },
    ],
  }),
  component: Waitlist,
});
