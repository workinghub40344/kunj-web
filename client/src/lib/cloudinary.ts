/**
 * Lightweight Cloudinary URL optimizer (replaces heavy @cloudinary/url-gen SDK).
 * Inserts f_auto,q_auto,c_scale,w_<width> without stripping version segments.
 */
export const getOptimizedImage = (url: string, width: number = 800): string => {
  if (!url) return "";
  if (!url.includes("res.cloudinary.com") || !url.includes("/upload/")) {
    return url;
  }
  if (url.includes("q_auto") && url.includes("f_auto")) {
    return url;
  }

  const transform = width <= 480
    ? `f_auto,q_auto:eco,c_scale,w_${width}`
    : `f_auto,q_auto,c_scale,w_${width}`;
  return url.replace("/upload/", `/upload/${transform}/`);
};

export const getResponsiveSrcSet = (
  url: string,
  widths: number[] = [480, 800, 1200]
): string | undefined => {
  if (!url || !url.includes("res.cloudinary.com") || !url.includes("/upload/")) {
    return undefined;
  }
  return widths.map((w) => `${getOptimizedImage(url, w)} ${w}w`).join(", ");
};
