import TikTokSuspensionGate from './TikTokSuspensionGate';

export const metadata = {
  title: 'TJB Management Inc. | Technology Company',
  description: 'TJB Management Inc. is a technology company founded by Tyler, providing creator-network services and digital tools.'
};
export default function Layout({ children }) {
  return <TikTokSuspensionGate>{children}</TikTokSuspensionGate>;
}
