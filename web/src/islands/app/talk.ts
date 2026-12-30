import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { getRoomMessages, type Talk } from "@app/api/actions/rooms";
import { qk } from "@app/api/keys";
import type { RoomMessage } from "@app/api/types";

/** What there is and what was said since; or, with nothing yet, the last page there is. */
async function newer(id: string, have?: Talk): Promise<Talk> {
  if (!have?.messages.length) return getRoomMessages(id, { before: 0 });
  const messages = [...have.messages];
  for (;;) {
    const page = await getRoomMessages(id, { after: messages.at(-1)!.id });
    if (!page.messages.length) return { ...have, messages };
    messages.push(...page.messages);
  }
}

/**
 * What was said in a room: the last page of it, then whatever is said while it is open, and what
 * was said before as it is asked for.
 *
 * Any change to the account's tasks says that the rooms may have changed too, so each of those asks
 * only for what is new. A message is never edited, so what is here already stays as it is, until the
 * room is cleared: what was said as far as `cleared` is gone from here as well.
 */
export function useTalk(id: string, cleared = 0) {
  const client = useQueryClient();
  const latest = useQuery({
    queryKey: qk.roomMessages(id),
    queryFn: () => newer(id, client.getQueryData(qk.roomMessages(id))),
  });
  // Where the page the room opened with starts. What is new goes at the other end of it.
  const first = latest.data?.messages[0]?.id ?? 0;
  const earlier = useInfiniteQuery({
    queryKey: qk.roomEarlier(id, first),
    queryFn: ({ pageParam }) => getRoomMessages(id, { before: pageParam }),
    initialPageParam: first,
    getNextPageParam: (page) => (page.more ? page.messages[0]!.id : undefined),
    // Only when somebody goes back that far.
    enabled: false,
  });
  // Each page is from before the one asked for ahead of it.
  const back = earlier.data?.pages.reduceRight<RoomMessage[]>(
    (all, page) => [...all, ...page.messages],
    [],
  );
  const more =
    first > cleared &&
    (earlier.data ? earlier.hasNextPage : !!latest.data?.more);
  return {
    messages:
      latest.data &&
      [...(back ?? []), ...latest.data.messages].filter((m) => m.id > cleared),
    /** Nothing of it could be loaded. Missing only what is newest, it says nothing: that comes with
     *  the next change. */
    failed: latest.isError && !latest.data,
    retry: () => void latest.refetch(),
    /** Whether there is more before the first of these. */
    more,
    earlierFailed: earlier.isError,
    earlierLoading: earlier.isFetching,
    loadEarlier: () => {
      if (more && !earlier.isFetching) void earlier.fetchNextPage();
    },
  };
}
