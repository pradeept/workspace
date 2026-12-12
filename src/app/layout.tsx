import "./workspace.css";
export const metadata = {
  title: "Document workspace",
  description: "Private document sharing and version history",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
