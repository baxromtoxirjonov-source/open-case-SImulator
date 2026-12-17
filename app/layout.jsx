export const metadata = {
  title: "CS2 Case Opening Simulator",
  description: "Browser-based CS2 Case & Capsule Opening Simulator built for a school demo.",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://community.fastly.steamstatic.com" />
        <link rel="dns-prefetch" href="https://community.fastly.steamstatic.com" />
        <link rel="dns-prefetch" href="https://community.cloudflare.steamstatic.com" />
      </head>
      <body style={{ margin: 0, backgroundColor: "#07090d", color: "#e6edf7" }}>
        {children}
      </body>
    </html>
  );
}
