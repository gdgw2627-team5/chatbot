import { motion } from "framer-motion";
import Image from "next/image";
import { useUiText } from "@/lib/ui-language";

const EASE = [0.22, 1, 0.36, 1] as const;

const Gem = () => (
  <div className="relative mb-6 flex items-center justify-center">
    <div className="absolute inset-[-35%] rounded-full bg-[oklch(0.86_0.08_15/0.7)] blur-3xl" />
    <motion.div
      animate={{ y: [0, -8, 0] }}
      transition={{
        duration: 4,
        ease: "easeInOut",
        repeat: Number.POSITIVE_INFINITY,
      }}
    >
      <Image
        alt=""
        className="relative h-auto w-40 drop-shadow-[0_16px_24px_oklch(0.41_0.158_21/0.25)] md:w-40"
        height={474}
        priority
        src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/images/waseda-cube.webp`}
        width={560}
      />
    </motion.div>
  </div>
);

export const Greeting = () => {
  const text = useUiText();
  return (
    <div className="flex flex-col items-center px-4 mt-15" key="overview">
      <motion.div
        animate={{ opacity: 1, scale: 1 }}
        initial={{ opacity: 0, scale: 0.9 }}
        transition={{ delay: 0.2, duration: 0.6, ease: EASE }}
      >
        <Gem />
      </motion.div>
      <motion.h1
        animate={{ opacity: 1, y: 0 }}
        className="text-center font-bold text-3xl leading-tight tracking-tight text-foreground md:text-5xl"
        initial={{ opacity: 0, y: 10 }}
        transition={{ delay: 0.35, duration: 0.5, ease: EASE }}
      >
        {text.greetingTitle}
        <br />
        <span className="text-primary">Waseda ANSWERS</span>
      </motion.h1>
      <motion.p
        animate={{ opacity: 1, y: 0 }}
        className="mt-4 text-center text-base text-muted-foreground md:text-lg"
        initial={{ opacity: 0, y: 10 }}
        transition={{ delay: 0.5, duration: 0.5, ease: EASE }}
      >
        {text.greetingSubtitle}
      </motion.p>
    </div>
  );
};
