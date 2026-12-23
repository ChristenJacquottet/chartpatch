import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "@/components/code-block";

/** First-party Markdown rendered as React elements. Raw HTML is not enabled. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="prose-chartpatch">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        components={{ pre: ({ node: _node, ...props }) => <CodeBlock {...props} /> }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
