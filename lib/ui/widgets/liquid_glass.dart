import 'dart:ui';
import 'package:flutter/material.dart';

class LiquidGlassSpec {
  final double blurSigma;
  final double tintAlphaStart;
  final double tintAlphaEnd;
  final BorderRadius borderRadius;
  final bool forceSolidFallback;
  final bool supportsShaderBlur;

  const LiquidGlassSpec({
    this.blurSigma = 24.0,
    this.tintAlphaStart = 0.74,
    this.tintAlphaEnd = 0.46,
    this.borderRadius = const BorderRadius.all(Radius.circular(18)),
    this.forceSolidFallback = false,
    this.supportsShaderBlur = true,
  });

  bool shouldUseSolidFallback(MediaQueryData? mq) {
    return forceSolidFallback ||
        !supportsShaderBlur ||
        (mq?.highContrast ?? false) ||
        (mq?.disableAnimations ?? false) ||
        (mq?.accessibleNavigation ?? false) ||
        (mq?.boldText ?? false);
  }
}

class LiquidGlassSurface extends StatelessWidget {
  final Widget child;
  final LiquidGlassSpec spec;
  final EdgeInsetsGeometry padding;

  const LiquidGlassSurface({
    super.key,
    required this.child,
    this.spec = const LiquidGlassSpec(),
    this.padding = const EdgeInsets.all(16),
  });

  @override
  Widget build(BuildContext context) {
    final mq = MediaQuery.maybeOf(context);
    final useSolid = spec.shouldUseSolidFallback(mq);

    if (useSolid) {
      return Container(
        padding: padding,
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: spec.borderRadius,
          border: Border.all(color: const Color(0xFF94A3B8), width: 1.5),
        ),
        child: child,
      );
    }

    return Container(
      decoration: BoxDecoration(
        borderRadius: spec.borderRadius,
        boxShadow: [
          BoxShadow(
            color: const Color(0xFF0F172A).withValues(alpha: 0.10),
            blurRadius: 32,
            offset: const Offset(0, 12),
            spreadRadius: -4,
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: spec.borderRadius,
        child: BackdropFilter(
          filter: ImageFilter.blur(
            sigmaX: spec.blurSigma,
            sigmaY: spec.blurSigma,
            tileMode: TileMode.clamp,
          ),
          child: Container(
            padding: padding,
            decoration: BoxDecoration(
              borderRadius: spec.borderRadius,
              gradient: LinearGradient(
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
                colors: [
                  Colors.white.withValues(alpha: spec.tintAlphaStart),
                  Colors.white.withValues(alpha: spec.tintAlphaEnd),
                ],
              ),
              border: Border.all(
                color: Colors.white.withValues(alpha: 0.65),
                width: 1.0,
              ),
            ),
            child: child,
          ),
        ),
      ),
    );
  }
}
