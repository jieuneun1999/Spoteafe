import { Mail, Phone, MapPin, Instagram, Facebook, Music2 } from 'lucide-react';
import { Link } from 'react-router';

export function Footer() {
  return (
    <footer className="bg-[#1F1210] text-[#F4EBE1] pt-16 pb-24 md:pb-6 relative z-20">
      <div className="max-w-7xl mx-auto px-6 md:px-12 lg:px-16">
        {/* Main Footer Content */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8 mb-12">
          {/* Brand Section */}
          <div>
            <h3 className="text-2xl mb-4 text-[#EACC9F]" style={{ fontFamily: 'Montserrat', fontWeight: 600, color: '#EACC9F' }}>poteafé</h3>
            <p className="text-[#F4EBE1]/90 text-sm leading-relaxed mb-4" style={{ fontFamily: 'Inter' }}>
              Good coffee. Great songs. A place where OPM meets your favorite coffee blends, and every sip tells a story.
            </p>
            <p className="text-[#EACC9F] italic text-[24px]" style={{ fontFamily: 'Allura' }}>
              Sip. Play. Repeat.
            </p>
          </div>

          {/* Explore */}
          <div>
            <h4 className="text-xs uppercase tracking-[0.2em] font-semibold mb-6 text-[#EACC9F]" style={{ fontFamily: 'Poppins', color: '#EACC9F' }}>
              Explore
            </h4>
            <ul className="space-y-3">
              <li>
                <Link to="/menu" className="text-[#F4EBE1]/90 hover:text-[#F4EBE1] transition-colors text-sm flex items-center gap-2" style={{ fontFamily: 'Inter' }}>
                  <span className="text-[#EACC9F]">→</span> Menu
                </Link>
              </li>
              <li>
                <Link to="/track" className="text-[#F4EBE1]/90 hover:text-[#F4EBE1] transition-colors text-sm flex items-center gap-2" style={{ fontFamily: 'Inter' }}>
                  <span className="text-[#EACC9F]">→</span> Orders
                </Link>
              </li>
              <li>
                <Link to="/" className="text-[#F4EBE1]/90 hover:text-[#F4EBE1] transition-colors text-sm flex items-center gap-2" style={{ fontFamily: 'Inter' }}>
                  <span className="text-[#EACC9F]">→</span> OPM Corner
                </Link>
              </li>
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h4 className="text-xs uppercase tracking-[0.2em] font-semibold mb-6 text-[#EACC9F]" style={{ fontFamily: 'Poppins', color: '#EACC9F' }}>
              Contact
            </h4>
            <ul className="space-y-3">
              <li className="flex items-start gap-3 text-[#F4EBE1]/90 text-sm" style={{ fontFamily: 'Inter' }}>
                <Phone size={16} className="text-[#EACC9F] mt-0.5 flex-shrink-0" />
                <span>@poteafe</span>
              </li>
              <li className="flex items-start gap-3 text-[#F4EBE1]/90 text-sm" style={{ fontFamily: 'Inter' }}>
                <Mail size={16} className="text-[#EACC9F] mt-0.5 flex-shrink-0" />
                <span> poteafe@gmail.com</span>
              </li>
              <li className="flex items-start gap-3 text-[#F4EBE1]/90 text-sm" style={{ fontFamily: 'Inter' }}>
                <MapPin size={16} className="text-[#EACC9F] mt-0.5 flex-shrink-0" />
                <span>123 Makiling St.,<br />OPM records, Manila<br />Philippines</span>
              </li>
            </ul>
          </div>

          {/* Stay Updated */}
          <div>
            <h4 className="text-xs uppercase tracking-[0.2em] font-semibold mb-6 text-[#EACC9F]" style={{ fontFamily: 'Poppins', color: '#EACC9F' }}>
              Stay Updated
            </h4>
            <p className="text-[#F4EBE1]/90 text-sm mb-4" style={{ fontFamily: 'Inter' }}>
              Get coffee deals, new tracks,<br />and OPM-inspired updates.
            </p>
            <div className="flex flex-col gap-2 mb-4">
              <input
                type="email"
                placeholder="Email address"
                className="w-full bg-[#F4EBE1]/10 border border-[#EACC9F]/30 rounded-lg px-4 py-2.5 text-sm text-[#F4EBE1] placeholder:text-[#F4EBE1]/50 focus:outline-none focus:border-[#EACC9F]/60 transition-colors"
                style={{ fontFamily: 'Inter' }}
              />
              <button className="w-full bg-[#EACC9F] hover:bg-[#D4BCA8] text-[#1F1210] px-6 py-2.5 rounded-lg font-semibold text-sm transition-colors" style={{ fontFamily: 'Poppins' }}>
                Subscribe
              </button>
            </div>
            {/* Social Icons */}
            <div className="flex gap-3">
              <a href="#" className="w-9 h-9 rounded-full border border-[#EACC9F]/40 flex items-center justify-center text-[#EACC9F] hover:bg-[#EACC9F]/10 hover:border-[#EACC9F] transition-all">
                <Instagram size={16} />
              </a>
              <a href="#" className="w-9 h-9 rounded-full border border-[#EACC9F]/40 flex items-center justify-center text-[#EACC9F] hover:bg-[#EACC9F]/10 hover:border-[#EACC9F] transition-all">
                <Facebook size={16} />
              </a>
              <a href="#" className="w-9 h-9 rounded-full border border-[#EACC9F]/40 flex items-center justify-center text-[#EACC9F] hover:bg-[#EACC9F]/10 hover:border-[#EACC9F] transition-all">
                <Music2 size={16} />
              </a>
            </div>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="border-t border-[#EACC9F]/30 pt-6 flex flex-col md:flex-row justify-between items-center gap-4">
          <div className="flex items-center gap-2 text-[#F4EBE1]/80 text-xs" style={{ fontFamily: 'Inter' }}>
            <span>© 2026 poteafé. All rights reserved.</span>
          </div>

          <div className="text-[#EACC9F] italic text-sm hidden md:flex items-center gap-1" style={{ fontFamily: 'Allura' }}>
          </div>

          <div className="flex items-center gap-6 text-[#F4EBE1]/80 text-xs" style={{ fontFamily: 'Inter' }}>
            <a href="#" className="hover:text-[#F4EBE1] transition-colors">Privacy Policy</a>
            <a href="#" className="hover:text-[#F4EBE1] transition-colors">Terms & Conditions</a>
            <a href="#" className="hover:text-[#F4EBE1] transition-colors">Support</a>
          </div>
        </div>
      </div>
    </footer>
  );
}
