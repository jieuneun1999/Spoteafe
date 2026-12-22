import { motion, useScroll, useTransform, AnimatePresence } from 'framer-motion';
import { useAppStore } from '../store';
import { ArrowRight, Leaf, Coffee, Sparkles, Heart } from 'lucide-react';
import { Link } from 'react-router';
import { useRef, useState, useEffect } from 'react';
import { DrinkCustomizationModal } from '../components/DrinkCustomizationModal';
import { Footer } from '../components/Footer';
import type { DrinkCustomization, Product } from '../store';
import { toast } from 'sonner';

/* ─── font-role constants (matches theme.css) ─────────────────────────────── */
const F_DISPLAY = 'Poppins';   // main headings
const F_SCRIPT = 'Allura';    // tagline & handwritten notes
const F_BODY = 'Inter';     // body paragraphs
const F_PRODUCT = 'Poppins';   // product names

const carouselImages = [
  'https://images.unsplash.com/photo-1495521821757-a1efb6729352?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixlib=rb-4.0.3&q=80&w=1080',
  'https://images.unsplash.com/photo-1558303420-be7dd9235284?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixlib=rb-4.0.3&q=80&w=1080',
  'https://images.unsplash.com/photo-1447933601403-0c6688de566e?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixlib=rb-4.0.3&q=80&w=1080',
  'https://images.unsplash.com/photo-1442512595331-e89e90ea1a29?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixlib=rb-4.0.3&q=80&w=1080',
];

export function Home() {
  const { addToCart, products, getProductAvailability } = useAppStore();
  const [customizingProduct, setCustomizingProduct] = useState<(Product & { name: string }) | null>(null);
  const [currentSlide, setCurrentSlide] = useState(0);
  const heroRef = useRef<HTMLElement>(null);
  const bestSellers = [products[1], products[4], products[6]].filter(Boolean);
  const signatureEspresso = products.find(p => p.name.includes('Espresso')) ?? products[0];

  useEffect(() => {
    const interval = setInterval(() => {
      setCurrentSlide((prev) => (prev + 1) % carouselImages.length);
    }, 4500);
    return () => clearInterval(interval);
  }, []);

  const { scrollYProgress } = useScroll({ target: heroRef, offset: ['start start', 'end start'] });
  const yText = useTransform(scrollYProgress, [0, 1], ['0%', '12%']);

  const containerVariants = {
    hidden: { opacity: 0 },
    show: { opacity: 1, transition: { staggerChildren: 0.15, delayChildren: 0.1 } },
  };
  const itemVariants = {
    hidden: { opacity: 0, y: 28, filter: 'blur(4px)' },
    show: { opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.75, ease: [0.25, 0.1, 0.25, 1] } },
  };

  const handleCustomAdd = (item: Product, customization: DrinkCustomization) => {
    if (!addToCart(item, customization)) {
      toast.error(`${item.name} is out of stock.`);
    }
  };

  return (
    <div className="overflow-hidden bg-[#F4EBE1]">

      {/* ════════════════════════════════════════════════════
          HERO  —  centered layout with background carousel
      ════════════════════════════════════════════════════ */}
      <section
        ref={heroRef}
        className="relative min-h-screen flex items-center justify-center overflow-hidden bg-[#F4EBE1]"
      >
        {/* BACKGROUND — image carousel */}
        <div className="absolute inset-0 w-full h-full bg-[#F4EBE1]">
          <AnimatePresence initial={false}>
            <motion.div
              key={currentSlide}
              className="absolute inset-0"
              initial={{ x: '100%', opacity: 0.4 }}
              animate={{ x: '0%', opacity: 0.4 }}
              exit={{ x: '-100%', opacity: 0 }}
              transition={{ duration: 1.2, ease: [0.32, 0.72, 0, 1] }}
            >
              <img
                src={carouselImages[currentSlide]}
                alt={`Coffee moment ${currentSlide + 1}`}
                className="w-full h-full object-cover"
              />
            </motion.div>
          </AnimatePresence>

          {/* Dark overlay for text readability */}
          <div className="absolute inset-0 bg-gradient-to-b from-[#26160A]/45 via-[#26160A]/45 to-[#26160A]/45" />

          {/* Slide indicators */}
          <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center gap-2 z-10">
            {carouselImages.map((_, i) => (
              <button
                key={i}
                onClick={() => setCurrentSlide(i)}
                aria-label={`Go to slide ${i + 1}`}
                className={`rounded-full transition-all duration-500 ${i === currentSlide
                    ? 'w-8 h-1.5 bg-[#F4EBE1]'
                    : 'w-3 h-1.5 bg-[#F4EBE1]/40 hover:bg-[#F4EBE1]/60'
                  }`}
              />
            ))}
          </div>
        </div>

        {/* CENTERED CONTENT */}
        <motion.div
          style={{ y: yText }}
          className="relative z-10 flex flex-col items-center justify-center text-center px-8 sm:px-12 lg:px-20 py-32 max-w-4xl mx-auto"
          initial="hidden"
          animate="show"
          variants={containerVariants}
        >
          {/* Eye-brow label */}
          <motion.div variants={itemVariants} className="flex items-center gap-3 mb-6">
            <div className="w-10 h-px bg-[#F4EBE1]/40" />
            <span style={{
              fontFamily: F_BODY,
              fontWeight: 500,
              fontSize: '0.65rem',
              letterSpacing: '0.35em',
              textTransform: 'uppercase',
              color: '#D4BCA8',
            }}>
              Spoteafe - Est. 2026
            </span>
            <div className="w-10 h-px bg-[#F4EBE1]/40" />
          </motion.div>

          {/* ── MAIN HEADING — Poppins (display) ── */}
          <motion.h1
            variants={itemVariants}
            style={{
              fontFamily: F_DISPLAY,
              fontWeight: 800,
              fontSize: 'clamp(3.5rem, 7vw, 6rem)',
              lineHeight: 1.05,
              letterSpacing: '-0.02em',
              color: '#F4EBE1',
              textShadow: '0 4px 20px rgba(0,0,0,0.4)',
            }}
            className="mb-4"
          >
            Good Coffee.<br />
            Great Songs.
          </motion.h1>

          {/* ── TAGLINE — Allura ── */}
          <motion.p
            variants={itemVariants}
            style={{
              fontFamily: F_SCRIPT,
              fontSize: 'clamp(1.6rem, 3vw, 2.2rem)',
              color: '#EACC9F',
              lineHeight: 1.35,
              textShadow: '0 2px 12px rgba(0,0,0,0.3)',
            }}
            className="mb-6"
          >
            Tamang tugtugan, perfect na kape.
          </motion.p>

          {/* ── BODY — Inter ── */}
          <motion.p
            variants={itemVariants}
            style={{
              fontFamily: F_BODY,
              fontWeight: 400,
              fontSize: '0.95rem',
              lineHeight: 1.8,
              color: '#F4EBE1',
              opacity: 0.85,
              textShadow: '0 2px 8px rgba(0,0,0,0.4)',
            }}
            className="mb-8 max-w-2xl"
          >
            Inspired by OPM. Crafted for every moment. Dito, bawat kape ay may kwento - tulad ng mga kantang tumatak sa atin.
          </motion.p>

          {/* CTA Buttons */}
          <motion.div variants={itemVariants} className="flex flex-wrap items-center justify-center gap-4 mb-8">
            <Link
              to="/menu"
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full bg-[#F4EBE1] text-[#2D1B13] transition-all hover:scale-105 hover:shadow-xl hover:shadow-[#F4EBE1]/20"
              style={{ fontFamily: F_DISPLAY, fontWeight: 500, fontSize: '0.8rem', letterSpacing: '0.05em' }}
            >
              Order Now
            </Link>
            <Link
              to="/menu"
              className="inline-flex items-center justify-center gap-2 px-8 py-3.5 rounded-full border-2 border-[#F4EBE1]/60 text-[#F4EBE1] backdrop-blur-sm bg-white/10 transition-all hover:bg-white/20 hover:scale-105"
              style={{ fontFamily: F_DISPLAY, fontWeight: 500, fontSize: '0.8rem', letterSpacing: '0.05em' }}
            >
              View Menu
            </Link>
          </motion.div>

          {/* Small tagline — Allura */}
          <motion.p
            variants={itemVariants}
            className="flex items-center gap-2"
            style={{ fontFamily: F_SCRIPT, fontSize: '1.15rem', color: '#EACC9F', textShadow: '0 2px 8px rgba(0,0,0,0.3)' }}
          >
            <Heart size={12} fill="#EACC9F" />
            Handcrafted with love, made for you.
          </motion.p>
        </motion.div>
      </section>

      {/* ════════════════════════════════════════════════════
          FEATURED DARK SECTIONS
      ════════════════════════════════════════════════════ */}
      <section className="bg-[#1F1210] py-20 px-6">
        <div className="max-w-7xl mx-auto space-y-12">

          {/* Section Title */}
          <div className="text-center mb-8">
            <div className="flex items-center justify-center gap-4 md:gap-6 mb-1 flex-nowrap">
              <div className="flex-1 max-w-[80px] h-px bg-[#EACC9F]/30" />
              <h2 style={{ fontFamily: F_SCRIPT, fontSize: 'clamp(2.5rem, 5vw, 4rem)', color: '#EACC9F', lineHeight: 1.2, whiteSpace: 'nowrap' }}>Now Playing</h2>
              <div className="flex-1 max-w-[80px] h-px bg-[#EACC9F]/30" />
            </div>
            <div className="flex justify-center mt-1">
              <div className="flex items-center gap-2">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M19 5L8 12L19 19V5Z" fill="#EACC9F" />
                  <rect x="6" y="5" width="2" height="14" fill="#EACC9F" />
                </svg>
                <div className="w-9 h-9 rounded-full bg-[#EACC9F] flex items-center justify-center">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <rect x="8" y="6" width="3" height="12" fill="#1F1210" />
                    <rect x="13" y="6" width="3" height="12" fill="#1F1210" />
                  </svg>
                </div>
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M5 5L16 12L5 19V5Z" fill="#EACC9F" />
                  <rect x="16" y="5" width="2" height="14" fill="#EACC9F" />
                </svg>
              </div>
            </div>
          </div>

          {/* ── FEATURED ITEMS (Simplified layout) ── */}
          {bestSellers.map((item, idx) => {
            const availability = getProductAvailability(item.id);
            const isOutOfStock = availability.isOutOfStock;
            const isImageLeft = idx % 2 === 0;

            return (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 50 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-100px' }}
                transition={{ duration: 0.8 }}
                className={`bg-[#1F1210] rounded-3xl overflow-hidden ${isOutOfStock ? 'opacity-60' : ''}`}
              >
                <div className={`${isImageLeft ? 'lg:grid lg:grid-cols-[480px_1fr]' : 'lg:grid lg:grid-cols-[1fr_480px]'} grid grid-cols-1 items-center gap-8 lg:gap-12 py-8 lg:py-12`}>
                  {isImageLeft ? (
                    <>
                      {/* Image column (fixed width) - larger for visual emphasis */}
                      <div className="flex justify-center lg:justify-start lg:pl-4">
                        <div className="relative h-[380px] w-[380px] lg:h-[480px] lg:w-[480px] overflow-hidden rounded-lg">
                          <img
                            src={item.image}
                            alt={item.name}
                            className="w-full h-full object-contain transform group-hover:scale-105 transition-transform duration-500 shadow-[0_8px_20px_rgba(0,0,0,0.14)]"
                          />
                        </div>
                      </div>

                      {/* Content column (flexible) */}
                      <div className="px-4 lg:px-0">
                        <motion.div
                          initial={{ opacity: 0, x: 30 }}
                          whileInView={{ opacity: 1, x: 0 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.7 }}
                        >
                          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#D4BCA8]/35 bg-[#2D1B13]/55 px-3 py-1">
                            <span style={{ fontFamily: F_DISPLAY, fontWeight: 600, fontSize: '0.62rem', letterSpacing: '0.08em', color: '#D4BCA8', textTransform: 'uppercase' }}>
                              Our Top Pick
                            </span>
                            <span style={{ fontFamily: F_BODY, fontWeight: 600, fontSize: '0.7rem', color: '#EACC9F' }}>★</span>
                          </div>

                          <h2 style={{ fontFamily: F_DISPLAY, fontWeight: 700, fontSize: 'clamp(1.6rem, 3.5vw, 2rem)', color: '#F4EBE1', lineHeight: 1.25, letterSpacing: '-0.01em' }} className="mb-3 text-left">{item.name}</h2>

                          <p style={{ fontFamily: F_BODY, fontWeight: 400, fontSize: '0.95rem', lineHeight: 1.8 }} className="text-[#F4EBE1]/70 mb-4 lg:mb-6 max-w-none lg:max-w-[85ch] text-justify">{item.description}</p>

                          <div className="flex items-center gap-6 mt-6">
                            <span style={{ fontFamily: F_DISPLAY, fontWeight: 700, fontSize: '1.5rem', color: '#EACC9F' }}>₱{item.price.toFixed(2)}</span>
                            <button
                              onClick={() => addToCart(item)}
                              disabled={isOutOfStock}
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full border border-[#D4BCA8]/40 text-[#D4BCA8] transition-all hover:bg-[#D4BCA8]/10 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-45"
                              style={{ fontFamily: F_DISPLAY, fontWeight: 500, fontSize: '0.7rem', letterSpacing: '0.06em' }}
                            >Order Now <ArrowRight size={12} /></button>
                          </div>
                        </motion.div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Content column first when image is on the right */}
                      <div className="px-4 lg:px-0">
                        <motion.div
                          initial={{ opacity: 0, x: -30 }}
                          whileInView={{ opacity: 1, x: 0 }}
                          viewport={{ once: true }}
                          transition={{ duration: 0.7 }}
                        >
                          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-[#D4BCA8]/35 bg-[#2D1B13]/55 px-3 py-1">
                            <span style={{ fontFamily: F_DISPLAY, fontWeight: 600, fontSize: '0.62rem', letterSpacing: '0.08em', color: '#D4BCA8', textTransform: 'uppercase' }}>
                              Our Top Pick
                            </span>
                            <span style={{ fontFamily: F_BODY, fontWeight: 600, fontSize: '0.7rem', color: '#EACC9F' }}>★</span>
                          </div>

                          <h2 style={{ fontFamily: F_DISPLAY, fontWeight: 700, fontSize: 'clamp(1.6rem, 3.5vw, 2rem)', color: '#F4EBE1', lineHeight: 1.25, letterSpacing: '-0.01em' }} className="mb-3 text-left">{item.name}</h2>

                          <p style={{ fontFamily: F_BODY, fontWeight: 400, fontSize: '0.95rem', lineHeight: 1.8 }} className="text-[#F4EBE1]/70 mb-4 lg:mb-6 max-w-none lg:max-w-[85ch] text-justify">{item.description}</p>

                          <div className="flex items-center gap-6 mt-6">
                            <span style={{ fontFamily: F_DISPLAY, fontWeight: 700, fontSize: '1.5rem', color: '#EACC9F' }}>₱{item.price.toFixed(2)}</span>
                            <button
                              onClick={() => addToCart(item)}
                              disabled={isOutOfStock}
                              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-full border border-[#D4BCA8]/40 text-[#D4BCA8] transition-all hover:bg-[#D4BCA8]/10 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-45"
                              style={{ fontFamily: F_DISPLAY, fontWeight: 500, fontSize: '0.7rem', letterSpacing: '0.06em' }}
                            >Order Now <ArrowRight size={12} /></button>
                          </div>
                        </motion.div>
                      </div>

                      {/* Image column (fixed width) when image is right - larger for visual emphasis */}
                      <div className="flex justify-center lg:justify-end lg:pr-4">
                        <div className="relative h-[380px] w-[380px] lg:h-[480px] lg:w-[480px] overflow-hidden rounded-lg">
                          <img
                            src={item.image}
                            alt={item.name}
                            className="w-full h-full object-contain transform group-hover:scale-105 transition-transform duration-500 shadow-[0_8px_20px_rgba(0,0,0,0.14)]"
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </motion.div>
            );
          })}

        </div>
      </section>

      <DrinkCustomizationModal
        open={Boolean(customizingProduct)}
        product={customizingProduct}
        onClose={() => setCustomizingProduct(null)}
        onSave={(customization) => {
          if (!customizingProduct) return;
          handleCustomAdd(customizingProduct, customization);
          setCustomizingProduct(null);
        }}
        confirmLabel="Add to cart"
      />

      {/* ════════════════════════════════════════════════════
          VALUES SECTION
      ════════════════════════════════════════════════════ */}
      <section className="py-24 px-6 max-w-6xl mx-auto bg-[#F4EBE1]">
        <div className="text-center mb-16">
          <h2 style={{ fontFamily: F_SCRIPT, fontSize: 'clamp(2.5rem, 5vw, 4rem)', color: '#2D1B13', lineHeight: 1.2 }}>Our Values</h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
          {[
            { title: 'Quality First', icon: Coffee, desc: 'Premium beans sourced from trusted farms worldwide.' },
            { title: 'Sustainability', icon: Leaf, desc: 'Eco-conscious practices in every step of our process.' },
            { title: 'Community', icon: Heart, desc: 'Building connections through shared moments and great coffee.' },
          ].map((val, idx) => (
            <motion.div
              key={idx}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: idx * 0.2 }}
              className="text-center space-y-4 px-4"
            >
              <div className="w-16 h-16 mx-auto rounded-full bg-[#D4BCA8]/20 flex items-center justify-center text-[#2D1B13] mb-6">
                <val.icon strokeWidth={1.5} size={28} />
              </div>
              <h3 style={{ fontFamily: F_DISPLAY, fontWeight: 700, fontSize: '1.15rem', color: '#2D1B13' }}>{val.title}</h3>
              <p style={{ fontFamily: F_BODY, fontWeight: 400, fontSize: '0.85rem', lineHeight: 1.6, color: '#2D1B13' }} className="opacity-60">{val.desc}</p>
            </motion.div>
          ))}
        </div>
      </section>

      <Footer />
    </div>
  );
}
