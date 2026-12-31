// src/components/layout/HeroSlider.tsx
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import { Card, CardContent } from "@/components/ui/card";
import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import Autoplay from "embla-carousel-autoplay";
import { getOptimizedImage, getResponsiveSrcSet } from '@/lib/cloudinary';

interface SliderImage {
    imageUrl: string;
    link: string;
}

const SLIDER_CACHE_KEY = 'kunj_slider_cache_v1';
const FALLBACK_HERO_IMAGE =
    'https://res.cloudinary.com/dm2kaeeri/image/upload/v1759129858/slider_images/ek9nzohxzlvyw4o97fzm.jpg';

function getInitialSliderImages(): SliderImage[] {
    try {
        const cached = localStorage.getItem(SLIDER_CACHE_KEY);
        if (cached) {
            const parsed = JSON.parse(cached) as SliderImage[];
            const valid = Array.isArray(parsed) ? parsed.filter((img) => Boolean(img?.imageUrl)) : [];
            if (valid.length > 0) return valid;
        }
    } catch {
        // Ignore storage errors
    }
    return [{ imageUrl: FALLBACK_HERO_IMAGE, link: '#' }];
}

const HeroSlider = () => {
    const API_URL = import.meta.env.VITE_API_URL;

    const { data: rawImages = [] } = useQuery<SliderImage[]>({
        queryKey: ['slider-images'],
        queryFn: async () => {
            const { data } = await axios.get<SliderImage[]>(`${API_URL}/api/slider`);
            return data;
        },
        initialData: getInitialSliderImages,
        initialDataUpdatedAt: 0, // Always refresh live slides in background
        staleTime: 2 * 60 * 1000,
    });

    const images = rawImages.filter((img) => Boolean(img?.imageUrl));

    // Cache live slider list so next visit renders exact latest hero immediately
    useEffect(() => {
        if (images.length > 0 && images[0].imageUrl !== FALLBACK_HERO_IMAGE) {
            try {
                localStorage.setItem(SLIDER_CACHE_KEY, JSON.stringify(images));
            } catch {
                // Ignore storage quota errors
            }
        }
    }, [images]);

    const slidesToRender = images.length > 0 ? images : [{ imageUrl: FALLBACK_HERO_IMAGE, link: '#' }];

    return (
        <Carousel
            className="w-full"
            plugins={[Autoplay({ delay: 3000, stopOnInteraction: false })]}
            opts={{ loop: true }}
        >
            <CarouselContent className="h-[30vh] md:h-[80vh]">
                {slidesToRender.map((image, index) => (
                    <CarouselItem key={image.imageUrl || index}>
                        <div className="p-1 h-full">
                            <Card className="h-full">
                                <CardContent className="flex items-center justify-center p-0 h-full">
                                    <img
                                        src={getOptimizedImage(image.imageUrl, 800)}
                                        srcSet={getResponsiveSrcSet(image.imageUrl, [480, 800, 1200])}
                                        sizes="100vw"
                                        width={1200}
                                        height={707}
                                        alt={`Slider Image ${index + 1}`}
                                        loading={index === 0 ? "eager" : "lazy"}
                                        decoding={index === 0 ? "sync" : "async"}
                                        fetchPriority={index === 0 ? "high" : "auto"}
                                        className="w-full h-full object-cover"
                                    />
                                </CardContent>
                            </Card>
                        </div>
                    </CarouselItem>
                ))}
            </CarouselContent>
            <CarouselPrevious className="absolute left-4 bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" />
            <CarouselNext className="absolute right-4 bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground" />
        </Carousel>
    );
};

export default HeroSlider;
