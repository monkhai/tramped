Pod::Spec.new do |s|
  s.name='Arena'
  s.version='1.0.0'
  s.summary='Metal view for Tramped'
  s.description=s.summary
  s.author='Tramped'
  s.homepage='https://expo.dev'
  s.platforms={:ios=>'16.4'}
  s.source={:path=>'.'}
  s.static_framework=true
  s.dependency 'ExpoModulesCore'
  s.source_files='*.{swift,cpp}'
  s.resource_bundles={'TrampedArtwork'=>['ArenaPreviews/*.webp','HomePosters/*.jpg']}
  s.frameworks='JavaScriptCore','MetalKit','DeviceCheck','CryptoKit'
  s.libraries='z','compression'
  s.swift_version='5.9'
end
