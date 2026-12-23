import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { checkBuild } from "@app/api/build";
import { qk } from "@app/api/keys";

/**
 * Keeps an open tab in step with what another one did.
 *
 * The server says only that something changed, so this refetches what is on screen rather than
 * patching a cache from a payload — one round trip against a second copy of the model that
 * would have to stay true.
 *
 * EventSource rather than a socket: it reconnects on its own with backoff, which is most of
 * what a socket here would need hand-writing.
 */
export function useLive() {
  const client = useQueryClient();

  useEffect(() => {
    let source: EventSource | undefined;
    const refresh = () => {
      client.invalidateQueries({ queryKey: qk.tasks });
      client.invalidateQueries({ queryKey: qk.tags });
      // What was said in a room, and by an agent as much as anybody, arrives this way too.
      client.invalidateQueries({ queryKey: qk.rooms });
      // Closing a room lets its agents go and opening it lets them back, which the count beside
      // Access has to hear about: no token changed, so nothing on this page asked again.
      client.invalidateQueries({ queryKey: qk.tokens });
    };

    const listen = () => {
      source?.close();
      source = new EventSource("/api/events");
      source.addEventListener("changed", refresh);
      // A reconnection means the stream was down, and anything that happened while it was down
      // was not delivered. Asking once on the way back is cheaper than tracking what was missed.
      // A deploy restarts the server, so the way back is also when a new build turns up.
      source.addEventListener("open", () => {
        refresh();
        void checkBuild();
      });
    };

    // A page that was left can be kept whole for the way back, its stream with it. A browser opens
    // six connections to a site over plain HTTP, so six of those and the next page never loads.
    const leave = () => source?.close();
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) listen();
    };

    listen();
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      leave();
    };
  }, [client]);
}
