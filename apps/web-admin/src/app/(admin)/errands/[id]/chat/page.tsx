import { ArrowLeft, MessagesSquare } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AdminHeader } from "@/components/admin/header";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, Notice } from "@/components/ui/notice";
import { fetchErrandThread, type ThreadMessage } from "@/lib/admin/errand-chat";
import { friendlyAdminError } from "@/lib/friendly-error";
import { cn } from "@/lib/utils";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One errand's chat, read only (F5.5): for a report or a dispute. */
export const metadata = { title: "Errand chat" };

export default async function ErrandChatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  let messages: ThreadMessage[] = [];
  let error: string | null = null;
  try {
    messages = await fetchErrandThread(id);
  } catch (e) {
    error = friendlyAdminError(e, "We couldn't load this chat. Refresh the page to try again.");
  }

  return (
    <>
      <AdminHeader section="Operations" title="Errand chat" />
      <Link href="/errands" className={buttonClass("outline", "sm", "mb-3")}>
        <ArrowLeft aria-hidden />
        Back to errands
      </Link>
      <Card>
        {error ? (
          <Notice tone="danger" title="Couldn't load this chat">
            {error}
          </Notice>
        ) : messages.length === 0 ? (
          <EmptyState icon={MessagesSquare} title="No messages">
            The customer and the rider haven&apos;t written to each other on this errand.
          </EmptyState>
        ) : (
          <ol className="mx-auto flex max-w-2xl flex-col gap-3" aria-label="Messages, oldest first">
            {messages.map((m) => (
              <Message key={m.id} message={m} />
            ))}
          </ol>
        )}
      </Card>
    </>
  );
}

function Message({ message }: { message: ThreadMessage }) {
  const rider = message.side === "rider";
  return (
    <li className={cn("flex max-w-[80%] flex-col gap-1", rider ? "self-end items-end" : "self-start items-start")}>
      <div
        className={cn(
          "rounded-2xl px-4 py-2.5 text-sm",
          rider ? "bg-info text-white" : "bg-surface-muted text-ink",
          message.reportStatus === "open" && "ring-2 ring-danger",
        )}
      >
        {message.photoUrl ? (
          <a href={message.photoUrl} target="_blank" rel="noreferrer">
            {/* A private link that lasts an hour: next/image would cache a copy. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={message.photoUrl} alt="Photo sent in the chat" className="mb-1.5 max-h-64 rounded-xl" />
          </a>
        ) : message.hasPhoto ? (
          <p className="italic">Photo (couldn&apos;t be loaded)</p>
        ) : null}
        {message.body ? <p className="whitespace-pre-wrap break-words">{message.body}</p> : null}
      </div>
      <p className="flex items-center gap-2 text-xs text-ink-muted">
        {rider ? "Rider" : "Customer"} ·{" "}
        {new Date(message.createdAt).toLocaleString("en-PH", {
          timeZone: "Asia/Manila",
          dateStyle: "medium",
          timeStyle: "short",
        })}
        {message.reportStatus ? (
          <Badge tone={message.reportStatus === "open" ? "danger" : "neutral"}>
            {message.reportStatus === "open" ? "Reported" : "Report reviewed"}
          </Badge>
        ) : null}
      </p>
    </li>
  );
}
