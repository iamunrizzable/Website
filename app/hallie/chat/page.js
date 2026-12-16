'use client';

import './page.css';

import ChatWidget from '../ChatWidget';
import SiteMenu from '@/app/SiteMenu';

export default function ContactHallie() {

  return (
    <>

      <div className="fade-top"></div>

      <SiteMenu />

      <main>
        <ChatWidget fullPage />

        <div className="footer">
          <p>© 2026 TJB Management Inc. All rights reserved.</p>
          <p>The TJB Management Inc. name, logo, website, and Hallie™ are the property of TJB Management Inc. and may not be copied, reproduced, or reused without prior written permission.</p>
          <p>All other logos and trademarks are the property of their respective owners and are not affiliated with or endorsed by TJB Management Inc.</p>
          <p>All rights not expressly granted herein are reserved by TJB Management Inc.</p>
        </div>
      </main>
    </>
  );
}
