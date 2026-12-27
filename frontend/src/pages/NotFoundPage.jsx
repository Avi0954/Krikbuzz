import { Link } from "react-router-dom";
import { Button } from "../components/ui/index.js";

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-md border-y border-line py-16 text-center">
      <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">
        404
      </p>
      <h1 className="mt-2 font-display text-3xl font-bold text-ink">
        Delivery not found
      </h1>
      <p className="mt-2 text-sm text-muted">
        The page you requested does not exist on KRiKBUZZ.
      </p>
      <div className="mt-6">
        <Link to="/">
          <Button>Back to Live</Button>
        </Link>
      </div>
    </div>
  );
}
